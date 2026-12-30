// Connects web/controllers.js to app.wasm and web/settings.js. No project state lives here.
import { connectControllers } from './controllers.js'

const SETTINGS_KEY = 'controllers'
const IDLE_MS = 400

const STATE = {
  disconnected: 0,
  connected: 1,
  refused: 2,
  learning: 3,
}

const OP = {
  begin: 0,
  set: 1,
  commit: 2,
  press: 3,
}

const KIND = {
  masterGain: 0,
  trackGain: 1,
  trackPan: 2,
  // The first macro of a track; the other seven follow.
  macro: 3,
}

const PRESS = {
  mute: 0,
  solo: 1,
  arm: 2,
  select: 3,
  play: 4,
  stop: 5,
  loop: 6,
  record: 7,
  rewind: 8,
  forward: 9,
  jog: 10,
}

const realtime = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
}

function parseSnapshot(text) {
  const snap = {
    masterGain: 0,
    masterMeter: 0,
    playing: false,
    loop: false,
    record: false,
    marker: 0,
    bpm: 120,
    tracks: [],
    macros: new Map(),
    byId: new Map(),
  }
  if (!text) return snap
  for (const line of text.split('\n')) {
    if (!line) continue
    const cols = line.split('\t')
    if (cols[0] === 'M' && cols.length >= 8) {
      snap.masterGain = Number(cols[1])
      snap.playing = cols[2] === '1'
      snap.loop = cols[3] === '1'
      snap.record = cols[4] === '1'
      snap.marker = Number(cols[5])
      snap.bpm = Number(cols[6])
      snap.masterMeter = Number(cols[7])
    } else if (cols[0] === 'T' && cols.length >= 10) {
      const track = {
        id: Number(cols[1]),
        gain: Number(cols[2]),
        pan: Number(cols[3]),
        mute: cols[4] === '1',
        solo: cols[5] === '1',
        arm: cols[6] === '1',
        select: cols[7] === '1',
        meter: Number(cols[8]),
        name: cols.slice(9).join('\t'),
      }
      snap.tracks.push(track)
      snap.byId.set(track.id, track)
    } else if (cols[0] === 'K' && cols.length >= 5) {
      snap.macros.set(`track.id.${cols[1]}.macro.${cols[2]}`, { trackId: Number(cols[1]), slot: Number(cols[2]), value: Number(cols[3]), name: cols.slice(4).join('\t') })
    }
  }
  return snap
}

function parseSaved(raw) {
  const assignments = Array.isArray(raw?.assignments)
    ? raw.assignments.filter((a) => a && typeof a === 'object' && typeof a.parameter === 'string' && typeof a.input === 'string')
    : []
  const surfaces = Array.isArray(raw?.surfaces)
    ? raw.surfaces.filter((s) => s && typeof s === 'object' && typeof s.input === 'string' && typeof s.output === 'string')
    : []
  return { assignments, surfaces }
}

function resolveTarget(snap, key) {
  if (key === 'master.gain') return { kind: KIND.masterGain, trackId: 0 }
  const macro = snap.macros.get(key)
  if (macro) return { kind: KIND.macro + macro.slot, trackId: macro.trackId }
  const idMatch = /^track\.id\.(\d+)\.(gain|pan)$/.exec(key)
  if (idMatch) {
    const id = Number(idMatch[1])
    if (!snap.byId.has(id)) return null
    return { kind: idMatch[2] === 'gain' ? KIND.trackGain : KIND.trackPan, trackId: id }
  }
  const ixMatch = /^track\.(\d+)\.(gain|pan)$/.exec(key)
  if (ixMatch) {
    const track = snap.tracks[Number(ixMatch[1])]
    if (!track) return null
    return { kind: ixMatch[2] === 'gain' ? KIND.trackGain : KIND.trackPan, trackId: track.id }
  }
  return null
}

function formatTarget(snap, parameter) {
  if (parameter === 'master.gain') return 'Main volume'
  const macroMatch = /^track\.id\.(\d+)\.macro\.(\d)$/.exec(parameter)
  if (macroMatch) {
    const track = macroMatch[1] === '0' ? 'Main' : snap.byId.get(Number(macroMatch[1]))?.name ?? 'Deleted track'
    return `${track} ${snap.macros.get(parameter)?.name ?? 'deleted macro'}`
  }
  const idMatch = /^track\.id\.(\d+)\.(gain|pan)$/.exec(parameter)
  if (idMatch) {
    const track = snap.byId.get(Number(idMatch[1]))
    const name = track ? track.name : 'Deleted track'
    return `${name} ${idMatch[2] === 'gain' ? 'volume' : 'pan'}`
  }
  return parameter
}

function formatBinding(a) {
  const kind = a.type === 'note' ? 'Note' : 'CC'
  const ch = Number.isInteger(a.channel) ? a.channel + 1 : 1
  return `${kind} ${a.number}, ch ${ch}`
}

/**
 * Manages Web MIDI controllers and Mackie Control desks for the app.
 * Never requests MIDI until connect() or learn() is called from a user gesture.
 */
export function createControls({
  settings,
  readSnapshot,
  gesture,
  report = () => {},
  navigator = globalThis.navigator,
  clock = realtime,
} = {}) {
  let saved = parseSaved(settings?.get?.(SETTINGS_KEY))
  let connected = null
  let access = null
  let inputs = []
  let outputs = []
  let error = ''
  let learningKey = null
  let lastSnapshotText = ''
  let snap = parseSnapshot('')
  const subscribers = new Set()

  // Keeps each in-flight gesture bound to the track chosen at begin().
  const active = new Map()
  // Coalesces rapid synchronous begin/set/commit edits (learned knobs) into one undo step.
  let coalescing = null

  function save() {
    settings?.set?.(SETTINGS_KEY, {
      assignments: saved.assignments,
      surfaces: saved.surfaces,
    })
  }

  function refreshSnapshot() {
    const text = readSnapshot?.() ?? ''
    if (text !== lastSnapshotText) {
      lastSnapshotText = text
      snap = parseSnapshot(text)
      return true
    }
    return false
  }

  function notify() {
    for (const fn of subscribers) fn()
  }

  function clearCoalescingTimer() {
    if (coalescing?.timer != null) {
      clock.clearTimeout(coalescing.timer)
      coalescing.timer = null
    }
  }

  function flushCoalescing() {
    if (!coalescing) return
    const { target } = coalescing
    clearCoalescingTimer()
    coalescing = null
    gesture(OP.commit, target.kind, target.trackId, 0)
  }

  function scheduleCoalescing() {
    clearCoalescingTimer()
    if (!coalescing) return
    coalescing.timer = clock.setTimeout(flushCoalescing, IDLE_MS)
  }

  function readPorts() {
    inputs = []
    outputs = []
    if (!access) return
    for (const [id, port] of access.inputs) {
      if (port.state !== 'disconnected') inputs.push({ id, name: port.name || id })
    }
    for (const [id, port] of access.outputs) {
      if (port.state !== 'disconnected') outputs.push({ id, name: port.name || id })
    }
  }

  function currentPairIndices() {
    const pair = saved.surfaces[0]
    if (!pair) return [0, 0]
    const inIx = inputs.findIndex((p) => p.id === pair.input)
    const outIx = outputs.findIndex((p) => p.id === pair.output)
    return [inIx >= 0 ? inIx + 1 : 0, outIx >= 0 ? outIx + 1 : 0]
  }

  function emitState() {
    refreshSnapshot()
    readPorts()
    const [pairIn, pairOut] = currentPairIndices()
    const lines = []
    if (error) lines.push(`E${error}`)
    if (learningKey) lines.push(`L${formatTarget(snap, learningKey)}`)
    for (const port of inputs) lines.push(`I${port.name}`)
    for (const port of outputs) lines.push(`O${port.name}`)
    lines.push(`P${pairIn} ${pairOut}`)
    for (const a of saved.assignments) {
      lines.push(`A${formatTarget(snap, a.parameter)} (${formatBinding(a)})`)
    }
    const state = learningKey
      ? STATE.learning
      : connected
        ? STATE.connected
        : error
          ? STATE.refused
          : STATE.disconnected
    report(state, lines.join('\n'))
  }

  function persistLearnedIfDone() {
    if (!connected) return
    const next = connected.assignments()
    const changed = JSON.stringify(next) !== JSON.stringify(saved.assignments)
    if (changed) {
      saved = { ...saved, assignments: next }
      save()
      if (learningKey) {
        learningKey = null
        emitState()
      }
    }
  }

  const program = {
    get(key) {
      refreshSnapshot()
      if (key === 'tracks') return snap.tracks.length
      if (key === 'master.gain') return snap.masterGain
      if (key === 'play') return snap.playing
      if (key === 'stop') return !snap.playing
      if (key === 'loop') return snap.loop
      if (key === 'record') return snap.record
      if (snap.macros.has(key)) return snap.macros.get(key).value
      const idMatch = /^track\.id\.(\d+)\.(gain|pan)$/.exec(key)
      if (idMatch) {
        const track = snap.byId.get(Number(idMatch[1]))
        return track ? track[idMatch[2]] : undefined
      }
      const ixMatch = /^track\.(\d+)\.(\w+)$/.exec(key)
      if (ixMatch) {
        const track = snap.tracks[Number(ixMatch[1])]
        return track ? track[ixMatch[2]] : undefined
      }
      return undefined
    },
    begin(key) {
      refreshSnapshot()
      const target = resolveTarget(snap, key)
      if (!target) {
        active.set(key, null)
        return
      }
      if (coalescing && coalescing.key === key) {
        clearCoalescingTimer()
        active.set(key, { target, beganAt: clock.now(), sets: 0, coalesced: true })
        return
      }
      flushCoalescing()
      gesture(OP.begin, target.kind, target.trackId, 0)
      active.set(key, { target, beganAt: clock.now(), sets: 0, coalesced: false })
    },
    set(key, value) {
      const entry = active.get(key)
      if (!entry) return
      entry.sets += 1
      gesture(OP.set, entry.target.kind, entry.target.trackId, value)
      if (learningKey) persistLearnedIfDone()
    },
    commit(key) {
      const entry = active.get(key)
      active.delete(key)
      if (!entry) return
      // A synchronous begin/set/commit from a knob move stays open briefly so a sweep is one undo step.
      if (entry.sets === 1 && clock.now() === entry.beganAt) {
        coalescing = { key, target: entry.target, timer: null }
        scheduleCoalescing()
        return
      }
      if (entry.coalesced) coalescing = null
      gesture(OP.commit, entry.target.kind, entry.target.trackId, 0)
    },
    press(key, value = 0) {
      refreshSnapshot()
      if (key in PRESS) {
        gesture(OP.press, PRESS[key], 0, value)
        sync()
        return
      }
      const ixMatch = /^track\.(\d+)\.(mute|solo|arm|select)$/.exec(key)
      if (ixMatch) {
        const track = snap.tracks[Number(ixMatch[1])]
        if (!track) return
        gesture(OP.press, PRESS[ixMatch[2]], track.id, 0)
        sync()
      }
    },
    subscribe(fn) {
      subscribers.add(fn)
      return () => subscribers.delete(fn)
    },
  }

  function wrapNavigator() {
    if (!navigator?.requestMIDIAccess) return navigator
    return {
      async requestMIDIAccess(opts) {
        const raw = await navigator.requestMIDIAccess(opts)
        access = raw
        let internal = null
        // Observe port hot-plug events while leaving controllers.js in charge of its handler.
        const proxy = {
          get inputs() { return raw.inputs },
          get outputs() { return raw.outputs },
          get sysexEnabled() { return raw.sysexEnabled },
          get onstatechange() { return internal },
          set onstatechange(fn) {
            internal = fn
            raw.onstatechange = fn
              ? (event) => {
                  fn(event)
                  wrapInputReceive()
                  emitState()
                }
              : null
          },
        }
        return proxy
      },
    }
  }

  function wrapInputReceive() {
    // Also detect learn completion when the very first move binds without calling program.set().
    if (!access) return
    for (const port of access.inputs.values()) {
      const original = port.onmidimessage
      if (!original || original._bloodlineWrapped) continue
      const wrapped = (event) => {
        original(event)
        if (learningKey) persistLearnedIfDone()
      }
      wrapped._bloodlineWrapped = true
      port.onmidimessage = wrapped
    }
  }

  async function reconnect() {
    flushCoalescing()
    if (connected) {
      connected.close()
      connected = null
    }
    const pairs = saved.surfaces.filter((s) => s.input && s.output && s.input !== s.output)
    try {
      connected = await connectControllers(program, {
        navigator: wrapNavigator(),
        surfaces: pairs,
        assignments: saved.assignments,
        clock,
      })
      wrapInputReceive()
      error = ''
      if (learningKey) connected.learn(learningKey)
      emitState()
      return true
    } catch (err) {
      connected = null
      access = null
      learningKey = null
      error = err?.message || 'Could not access MIDI devices. Check MIDI permission for this site.'
      emitState()
      return false
    }
  }

  function sync() {
    // Runs with every report from the audio, so it costs nothing without a controller.
    if (connected && refreshSnapshot()) notify()
  }

  return {
    connect: reconnect,
    disconnect() {
      flushCoalescing()
      learningKey = null
      error = ''
      if (connected) {
        connected.close()
        connected = null
      }
      access = null
      emitState()
    },
    async learn(key) {
      if (!key) {
        learningKey = null
        connected?.learn(null)
        emitState()
        return false
      }
      learningKey = key
      if (!connected) {
        const ok = await reconnect()
        if (!ok) return false
      } else {
        connected.learn(key)
        wrapInputReceive()
        emitState()
      }
      return true
    },
    cancelLearn() {
      learningKey = null
      connected?.learn(null)
      emitState()
    },
    remove(index) {
      if (!Number.isInteger(index) || index < 0 || index >= saved.assignments.length) return
      saved = {
        ...saved,
        assignments: saved.assignments.filter((_, i) => i !== index),
      }
      save()
      if (connected) return reconnect()
      emitState()
    },
    pair(in1Based, out1Based) {
      if (!in1Based || !out1Based) {
        saved = { ...saved, surfaces: [] }
        save()
        if (connected) return reconnect()
        emitState()
        return
      }
      readPorts()
      const input = inputs[in1Based - 1]
      const output = outputs[out1Based - 1]
      if (!input || !output) {
        error = 'Choose an available MIDI input and output.'
        emitState()
        return
      }
      if (input.id === output.id) {
        error = 'Each surface needs its own MIDI input and output.'
        emitState()
        return
      }
      saved = { ...saved, surfaces: [{ input: input.id, output: output.id }] }
      save()
      error = ''
      if (connected) return reconnect()
      emitState()
    },
    sync,
    refresh: emitState,
    close() {
      flushCoalescing()
      if (connected) {
        connected.close()
        connected = null
      }
      access = null
      subscribers.clear()
    },
    assignments: () => saved.assignments.map((a) => ({ ...a })),
  }
}
