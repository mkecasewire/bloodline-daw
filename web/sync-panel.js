// Connects web/midi-sync.js to the app's Preferences > Sync page and the audio transport.
import { wording } from './desktop.js'
import { createMidiFollower, createMidiSender } from './midi-sync.js'
import { outputDelay } from './output-time.js'
import { DEFAULT_START, RATE_NAMES, createTimecodeFollower, createTimecodeSender, parseTime } from './timecode.js'
import { lend, pull } from './wasm.js'

export const SYNC_KEY = 'midi-sync'
// The numbers of `app_sync`.
export const SYNC_STATE = { off: 0, unavailable: 1, on: 2 }
const NO_FULL = 'Some MIDI is not allowed. Timecode is sent only during playback.'
const STILL_NO = wording('Still refused. Allow MIDI for this page in the browser settings.', 'MIDI access is still blocked. Check device permissions.')
// ms that a follower which was made anew has to find its leader again.
const REJOIN = 1500
const MIN_OFFSET = -100
const MAX_OFFSET = 100
const MOST_PORTS = 16

function clampOffset(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.max(MIN_OFFSET, Math.min(MAX_OFFSET, Math.round(n)))
}

/** The choices for MIDI timecode in what was saved: whether it leads instead of the clock, its rate and the start of the song. */
function timecodeOf(raw) {
  return {
    timecode: raw?.timecode === true,
    rate: RATE_NAMES[raw?.rate] ? Number(raw.rate) : 1,
    start: typeof raw?.start === 'string' && parseTime(raw.start) ? raw.start : DEFAULT_START,
  }
}

/** True when an input and an output refer to the same MIDI device (by id or case-insensitive name). */
export function sameDevice(a, b) {
  if (!a || !b) return false
  if (a.id && b.id && a.id === b.id) return true
  const an = (a.name || '').trim().toLowerCase()
  const bn = (b.name || '').trim().toLowerCase()
  return !!an && an === bn
}

function loadSaved(settings) {
  const raw = settings?.get?.(SYNC_KEY)
  if (!raw || typeof raw !== 'object') return { on: false, input: '', outputs: [], names: {}, ...timecodeOf() }
  const outputs = Array.isArray(raw.outputs)
    ? raw.outputs
        .filter((item) => item && typeof item.id === 'string' && item.id)
        .slice(0, MOST_PORTS)
        .map((item) => ({ id: item.id, offset: clampOffset(item.offset) }))
    : []
  const names = {}
  if (raw.names && typeof raw.names === 'object') {
    for (const [id, name] of Object.entries(raw.names)) if (typeof name === 'string') names[id] = name.slice(0, 200)
  }
  return { on: !!raw.on, input: typeof raw.input === 'string' ? raw.input : '', outputs, names, ...timecodeOf(raw) }
}

/**
 * Manages sending and following MIDI clock or MIDI timecode.
 * Off by default and remembered in `settings`. Never requests MIDI until `enable()` is called
 * (or `resume()` finds permission was already granted while saved as on).
 */
export function createSyncPanel({
  settings,
  audio,
  getUi,
  requestMidi = (options) => navigator.requestMIDIAccess?.(options),
  permissions = globalThis.navigator?.permissions,
  report = () => {},
  now = () => performance.now(),
  setTimer = (fn, ms) => globalThis.setInterval(fn, ms),
  clearTimer = (id) => globalThis.clearInterval(id),
  pollMs = 20,
}) {
  let saved = loadSaved(settings)
  let midi
  // Whether the browser was asked for full frames of timecode, which are system exclusive messages.
  let askedFull = false
  let state = SYNC_STATE.off
  let on = false
  let following = ''
  // Whether the song runs by the other machine now; its loop rests meanwhile.
  let leads = false
  let rejoin = -Infinity
  let problem = ''
  let activeInput
  let activeOutputs = []
  let sender
  let follower
  let timer
  let lastBpm = 120
  let lastSeekSeconds = 0
  // Where the start marker and the playhead of a song at rest were, and which of them moved last.
  let restMarker, restHead, rest = 0

  function save() {
    settings?.set?.(SYNC_KEY, saved)
  }

  function listPorts(map) {
    if (!map) return []
    const out = []
    for (const port of map.values()) {
      if (out.length >= MOST_PORTS) break
      if (port.state === 'disconnected') continue
      out.push(port)
    }
    return out
  }

  function readTransport() {
    const ui = getUi?.()
    if (ui?.exports?.app_transport_state) {
      const data = new Float64Array(7)
      const got = pull(ui.exports, Float64Array, (ptr, len) => ui.exports.app_transport_state(ui.handle, ptr, len))
      if (got.length >= 5) {
        data.set(got.subarray(0, 7))
        if (data[1] > 0 && Number.isFinite(data[1])) lastBpm = data[1]
        return {
          playing: data[0] > 0.5,
          bpm: lastBpm,
          from: data[5],
          marker: got.length > 6 ? data[6] : undefined,
          loop: data[2] > 0.5 && data[4] - data[3] >= 0.25 ? { start: data[3], end: data[4] } : undefined,
        }
      }
    }
    const head = audio.playhead()
    return { playing: !!head.playing, bpm: lastBpm, from: 0, loop: undefined }
  }

  const player = {
    position() {
      const { bpm, from } = readTransport()
      return Math.max(0, from + (audio.playhead().position * bpm) / 60)
    },
    tempo(value) {
      if (value !== undefined) {
        if (!Number.isFinite(value) || value <= 0) return lastBpm
        const clamped = Math.max(20, Math.min(400, value))
        const ui = getUi?.()
        if (ui?.exports?.app_follow_tempo) {
          if (ui.exports.app_follow_tempo(ui.handle, clamped)) {
            lastBpm = clamped
            ui.wake?.()
          }
        } else {
          lastBpm = clamped
        }
        return lastBpm
      }
      return readTransport().bpm
    },
    playing: () => !!audio.playhead().playing,
    loop: () => readTransport().loop,
    seek(beat) {
      const { bpm, from } = readTransport()
      const seconds = Math.max(0, ((beat - from) * 60) / bpm)
      lastSeekSeconds = seconds
      audio.seek?.(seconds)
    },
    play() {
      audio.play?.(lastSeekSeconds)
    },
    stop() {
      audio.stop?.()
    },
  }

  // In seconds as they are heard. MIDI timecode counts time, whatever the tempo does.
  const timePlayer = {
    delay: () => outputDelay(audio.clock()),
    playing: () => !!audio.playhead().playing,
    position: () => audio.playhead().position - timePlayer.delay(),
    rest() {
      const { marker } = readTransport()
      const { position } = audio.playhead()
      if (position !== restHead) rest = position
      else if (marker !== undefined && marker !== restMarker) rest = marker
      restHead = position
      restMarker = marker
      return rest
    },
    loopEnd() {
      const { bpm, from, loop } = readTransport()
      return loop ? ((loop.end - from) * 60) / bpm : Infinity
    },
    play: (seconds) => audio.play?.(seconds),
    seek: (seconds) => audio.seek?.(seconds),
    stop: () => audio.stop?.(),
  }

  const nameOf = (port) => (port.name || port.id).replaceAll('\n', ' ')

  /** What was chosen stays in the list while it is unplugged, or the app would forget it with the next change. */
  function addMissing(list, choices) {
    for (const { id, offset = 0 } of choices) {
      if (list.some((port) => port.id === id)) continue
      if (list.length === MOST_PORTS) list.splice(list.findLastIndex((port) => !port.on), 1)
      list.push({ id, name: `${saved.names[id] ?? 'A device'} (not connected)`, on: true, offset })
    }
  }

  /** Keeps the names of the chosen devices for when they are unplugged. */
  function saveNames() {
    const ports = [...listPorts(midi?.inputs), ...listPorts(midi?.outputs)]
    const names = {}
    for (const id of [saved.input, ...saved.outputs.map((choice) => choice.id)]) {
      const port = ports.find((port) => port.id === id)
      const name = port ? nameOf(port) : saved.names[id]
      if (name) names[id] = name
    }
    if (JSON.stringify(names) === JSON.stringify(saved.names)) return
    saved = { ...saved, names }
    save()
  }

  function pushState() {
    const ui = getUi?.()
    if (!ui?.exports?.app_sync) return
    const inputs = listPorts(midi?.inputs).map((port) => ({ id: port.id, name: nameOf(port), on: activeInput?.id === port.id }))
    const outputs = listPorts(midi?.outputs).map((port) => {
      const chosen = activeOutputs.find((item) => item.port.id === port.id)
      return { id: port.id, name: nameOf(port), on: !!chosen, offset: chosen ? chosen.offset : 0 }
    })
    if (on) {
      addMissing(inputs, saved.input ? [{ id: saved.input }] : [])
      addMissing(outputs, saved.outputs)
    }
    const payload = new TextEncoder().encode(JSON.stringify({ on, following, problem, inputs, outputs, timecode: saved.timecode, rate: saved.rate, start: saved.start, leads, partial: partial() }))
    lend(ui.exports, [payload], (ptr, len) => ui.exports.app_sync(ui.handle, state, ptr, len))
    ui.wake?.()
  }

  /** Whether the browser keeps back the messages that timecode needs at rest. */
  const partial = () => on && saved.timecode && midi?.sysexEnabled === false

  /** Tells the app when the other machine begins or ends to lead. */
  function follow() {
    const status = follower.update(now())
    const next = saved.timecode ? status.leads : status.playing
    if (next) rejoin = -Infinity
    if (next !== leads && (next || now() >= rejoin)) {
      leads = next
      pushState()
    }
    return status
  }

  function unlinkInput() {
    if (activeInput) activeInput.onmidimessage = null
    activeInput = undefined
    follower = undefined
    following = ''
    leads = false
    rejoin = -Infinity
  }

  function unlinkOutputs() {
    sender?.close()
    sender = undefined
    activeOutputs = []
  }

  function setPolling(wanted) {
    if (wanted && timer === undefined) timer = setTimer(tick, pollMs)
    else if (!wanted && timer !== undefined) {
      clearTimer(timer)
      timer = undefined
    }
  }

  function stopLinks() {
    unlinkOutputs()
    unlinkInput()
    setPolling(false)
  }

  function linkInput(wantedIn) {
    const led = leads && activeInput?.id
    unlinkInput()
    if (!wantedIn) return
    activeInput = wantedIn
    following = nameOf(wantedIn)
    if (led === wantedIn.id) {
      leads = true
      rejoin = now() + REJOIN
    }
    follower = (saved.timecode ? createTimecodeFollower : createMidiFollower)({
      player: saved.timecode ? timePlayer : player,
      start: saved.start,
      now,
      onProblem(message) {
        audio.stop?.()
        problem = message
        following = ''
        report(message)
        pushState()
      },
    })
    wantedIn.onmidimessage = (event) => {
      follower.receive(event)
      follow()
    }
  }

  function linkOutputs(wanted) {
    unlinkOutputs()
    if (!wanted.length) return
    activeOutputs = wanted
    sender = saved.timecode
      ? createTimecodeSender({ player: timePlayer, outputs: activeOutputs, rate: saved.rate, start: saved.start, full: midi.sysexEnabled !== false, now })
      : createMidiSender({ context: audio.clock, player, outputs: activeOutputs })
  }

  /** Links the chosen devices. What goes on as it was is left alone unless `anew`, for a new link stops and starts. */
  function rebuild(anew = false) {
    if (!on || !midi) return stopLinks()
    saveNames()
    const outputs = listPorts(midi.outputs)
    const wantedIn = saved.input ? listPorts(midi.inputs).find((port) => port.id === saved.input) : undefined
    if (anew || wantedIn !== activeInput) linkInput(wantedIn)
    // Never both send to and follow the same device.
    const wantedOut = saved.outputs
      .map((choice) => ({ port: outputs.find((port) => port.id === choice.id), offset: clampOffset(choice.offset) }))
      .filter((item) => item.port && (!activeInput || !sameDevice(item.port, activeInput)))
    const same = wantedOut.length === activeOutputs.length && wantedOut.every(({ port, offset }, i) => port === activeOutputs[i].port && offset === activeOutputs[i].offset)
    if (anew || !same) linkOutputs(wantedOut)
    setPolling(!!(sender || follower))
  }

  /** A device came or went. When it is the one that the song follows, the song stops, as when its signal ends. */
  function portsChanged() {
    const was = activeInput
    const led = leads
    rebuild()
    if (was && led && !activeInput) {
      audio.stop?.()
      problem = `${nameOf(was)} was unplugged, so the song stopped.`
      report(problem)
    }
    pushState()
  }

  function tick() {
    try {
      sender?.update()
      if (follower) {
        const status = follow()
        if (status.locked && activeInput) {
          const name = nameOf(activeInput) + (saved.timecode ? `, ${RATE_NAMES[status.rate]} frames a second` : '')
          if (following !== name || problem) {
            following = name
            problem = ''
            pushState()
          }
        }
      }
    } catch (error) {
      problem = error.message
      report(error.message)
      stopLinks()
      pushState()
    }
  }

  /** Asks for MIDI, for timecode with full frames. Without leave for those the rest still works. */
  async function askMidi() {
    askedFull = saved.timecode
    if (saved.timecode) {
      const access = await Promise.resolve(requestMidi({ sysex: true })).catch(() => null)
      if (access) return access
    }
    return requestMidi()
  }

  async function enable() {
    if (!requestMidi) {
      state = SYNC_STATE.unavailable
      on = false
      problem = 'Web MIDI is unavailable here.'
      pushState()
      return false
    }
    try {
      const again = askedFull && partial()
      if (!midi || (saved.timecode && (!askedFull || again))) {
        // Without an answer, what was allowed before goes on.
        const access = (await askMidi().catch((error) => {
          if (!midi) throw error
        })) ?? midi
        if (!access) {
          state = SYNC_STATE.unavailable
          on = false
          problem = 'Web MIDI is unavailable here.'
          pushState()
          return false
        }
        if (midi) midi.onstatechange = null
        midi = access
        midi.onstatechange = () => {
          if (on) portsChanged()
        }
      }
      state = SYNC_STATE.on
      on = true
      problem = partial() ? (again ? STILL_NO : NO_FULL) : ''
      saved = { ...saved, on: true }
      save()
      rebuild(true)
      pushState()
      return true
    } catch (error) {
      state = SYNC_STATE.unavailable
      on = false
      problem = error?.message || 'MIDI permission was not given.'
      pushState()
      return false
    }
  }

  function disable() {
    stopLinks()
    on = false
    state = SYNC_STATE.off
    problem = ''
    saved = { ...saved, on: false }
    save()
    pushState()
  }

  function applyConfig() {
    const ui = getUi?.()
    if (!ui?.exports?.app_sync_config) return
    const bytes = pull(ui.exports, Uint8Array, (ptr, len) => ui.exports.app_sync_config(ui.handle, ptr, len))
    if (!bytes.length) return
    let parsed
    try {
      parsed = JSON.parse(new TextDecoder().decode(bytes))
    } catch {
      return
    }
    const nextInput = typeof parsed.input === 'string' ? parsed.input : ''
    const nextOutputs = Array.isArray(parsed.outputs)
      ? parsed.outputs
          .filter((item) => item && typeof item.id === 'string' && item.id)
          .slice(0, MOST_PORTS)
          .map((item) => ({ id: item.id, offset: clampOffset(item.offset) }))
      : []
    const before = saved
    saved = { on: !!parsed.on, input: nextInput, outputs: nextOutputs, names: saved.names, ...timecodeOf(parsed) }
    save()
    if (!saved.on) return disable()
    if (saved.timecode && !askedFull) return enable()
    problem = partial() ? NO_FULL : ''
    rebuild(['timecode', 'rate', 'start'].some((key) => saved[key] !== before[key]))
    if (activeInput) following ||= nameOf(activeInput)
    pushState()
  }

  /** Resumes MIDI sync after reload only when saved as on and permission is already granted. */
  async function resume() {
    if (!saved.on) {
      pushState()
      return false
    }
    const answer = await permissions?.query?.(saved.timecode ? { name: 'midi', sysex: true } : { name: 'midi' }).catch(() => null)
    if (answer?.state === 'granted') return enable()
    pushState()
    return false
  }

  return {
    enable,
    disable,
    applyConfig,
    resume,
    pushState,
    tick,
    /** The page goes away. It may come back as it was, so the app hears that nobody leads. */
    dispose() {
      const led = leads
      stopLinks()
      if (led) pushState()
    },
    isOn: () => on,
    following: () => following,
  }
}
