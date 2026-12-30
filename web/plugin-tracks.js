// Runs tracks through VST3 plugins ahead of playback. See "Plugins on tracks" in docs/architecture.md.
import { breathe, chunks, planSamples } from './wasm.js'

// The numbers of `app_plugin_status`.
export const STATUS = { offline: 0, working: 1, ready: 2, missing: 3, stopped: 4, refused: 5, stored: 6 }

// `session.FIRST_RENDER` and `session.RENDER_TAIL_S`.
const FIRST_RENDER = 2 ** 30
const TAIL_S = 10
// The room of a track's sound grows in steps, so that a longer song seldom needs a new one.
const ROOM_S = 30
// A knob is heard this long after the playhead at the soonest.
const AHEAD_S = 0.01
// While the user turns a knob, processing stays this far ahead of the playhead, so that every step of the turn is heard. It
// moves further ahead when sound arrives with less than `SPARE_S` left, and the next turn tries a little less.
const LEAD_S = 0.03
const SPARE_S = 0.005
const LEAD_STEP_S = 0.01
const MOST_LEAD_S = 0.1
const LEAST_STEP = 256
const PAUSE_MS = 3
// The turn is over once nothing has moved for this long.
const TURN_MS = 1000
// Sound before the place where processing starts again, for filters and fades to settle.
const SETTLE_S = 0.25
const FIRST_STEP = 2048
const LAST_STEP = 65536
// While the song plays, a slow plugin must not keep a turned knob waiting.
const LAST_STEP_PLAYING = 16384
const BLOCK = 4096
const BLEND = 64
const SILENCE = 1e-5
// Settings are kept once the user has let go of a knob for this long.
const KEEP_MS = 500
// What plugins report right after they got settings is not the user's doing.
const QUIET_MS = 1000
// A result is stored once nothing has changed for this long.
const STORE_MS = 2000

export function toBase64(bytes) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(text)
}

const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
const digest = async (bytes) => hex(await crypto.subtle.digest('SHA-256', bytes))

const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
const sameWords = (a, b) => a?.length === b.length && a.every((x, i) => x === b[i])

/**
 * `app` calls the `app_plugin_*` functions, `audio` is what `createAudio` returns, `newEngine()` resolves to an `Engine` at
 * the output's rate, `kept` is what `openRenders` returns and `later` is `setTimeout`.
 */
export function createPluginTracks({ app, audio, newEngine, report, kept, later = setTimeout }) {
  let companion = null
  let installed = new Set()
  let lastSound = FIRST_RENDER
  let lead = LEAD_S
  // Track id to `{ stages, sound, fits, again, busy }`; device id to its stage. `sound` is the newest finished
  // result, and `fits` says that it came from storage and nothing has changed since.
  const tracks = new Map()
  const stages = new Map()
  const windows = new Set()
  // Sample id to the digest of its audio, by which stored results are found again.
  const prints = new Map()

  function setStatus(stage, status) {
    if (stage.status === status) return
    stage.status = status
    app.status(stage.device, status)
  }

  function wake(track) {
    track.again = true
    track.busy ??= work(track).finally(() => {
      track.busy = null
      if (track.again && companion && !blocked(track)) wake(track)
    })
  }

  // After a crash only the user starts a plugin again.
  const blocked = (track) => track.gone || track.stages.some((stage) => stage.crashed)

  async function work(track) {
    while (track.again && companion && !blocked(track)) {
      track.again = false
      const using = companion
      try {
        for (const stage of track.stages) await prepare(stage)
        if (track.gone) return
        // A stored result that still fits saves the work.
        if (track.fits || (!track.sound && (await recall(track)))) for (const stage of track.stages) setStatus(stage, usable(stage) ? STATUS.ready : STATUS.stored)
        else await render(track)
      } catch (error) {
        if (using !== companion || blocked(track)) return
        report(`A track could not be played through its plugins: ${error.message}`)
        for (const stage of track.stages) setStatus(stage, STATUS.refused)
        return
      }
    }
  }

  const usable = (stage) => stage.number !== undefined

  /** Names a result by all that goes into it: the plans, the audio in them, the plugins and their settings. */
  async function keyOf(track) {
    const parts = [audio.sampleRate(), track.end]
    for (const { plugin, stamp, words } of track.stages) {
      parts.push(plugin, stamp, await digest(words))
      for (const id of planSamples(words)) {
        if (id === FIRST_RENDER) continue
        if (!prints.has(id)) {
          const sample = await audio.load(id)
          if (!sample) return
          const sides = await Promise.all(sample.channels.map(digest))
          prints.set(id, sides.join())
        }
        parts.push(prints.get(id))
      }
    }
    return digest(new TextEncoder().encode(parts.join('\n')))
  }

  /** Uses the stored result of a track. False if there is none that fits. */
  async function recall(track) {
    const key = await keyOf(track)
    const found = key && (await kept.get(key))
    if (!found || track.gone || track.again) return false
    const sound = { ...found, id: ++lastSound, device: track.stages.at(-1).device }
    track.sound = sound
    track.key = key
    track.fits = true
    await audio.provide(sound.id)
    if (track.gone) return false
    app.sound(sound.device, sound.id, sound.seconds)
    return true
  }

  /** Stores the result of a track, unless it changes again or lacks a plugin. */
  async function store(track) {
    if (track.gone || track.busy || !track.sound || !track.stages.every((stage) => stage.status === STATUS.ready)) return
    const { sound } = track
    const key = await keyOf(track)
    if (!key || key === track.key || track.gone || track.busy) return
    const frames = Math.ceil(sound.seconds * sound.rate)
    await kept.put(key, { rate: sound.rate, seconds: sound.seconds, channels: sound.channels.map((data) => data.slice(0, frames)) })
    if (track.key) await kept.drop(track.key)
    track.key = key
  }

  /** Looks for stored results while there is no companion to make them. */
  async function recallAll(track) {
    if (companion || track.sound || track.busy) return
    track.again = false
    track.busy = recall(track)
      .then((found) => found && !companion && track.stages.forEach((stage) => setStatus(stage, STATUS.stored)))
      .finally(() => {
        track.busy = null
        if (!track.again || track.gone) return
        if (companion) wake(track)
        else recallAll(track)
      })
  }

  /** Opens the plugin of a stage, unless it is open, and gives it the settings of the project. */
  async function prepare(stage) {
    if (stage.closed) return
    if (!usable(stage) && !stage.refused) {
      if (!installed.has(stage.plugin)) return setStatus(stage, STATUS.missing)
      setStatus(stage, STATUS.working)
      try {
        const opened = await companion.open(stage.plugin, audio.sampleRate())
        stage.untouched = await companion.state(opened.plugin)
        Object.assign(stage, { number: opened.plugin, latency: opened.latency, window: opened.window, stale: !!app.state(stage.device) })
        if (stage.closed) return void companion.close(stage.number).catch(() => {})
      } catch (error) {
        if (!companion || stage.crashed) throw error
        stage.refused = true
        setStatus(stage, STATUS.refused)
        return report(`${stage.name} could not be opened: ${error.message}`)
      }
    }
    if (!usable(stage)) return
    if (stage.stale) {
      stage.stale = false
      const text = app.state(stage.device)
      stage.quietUntil = Date.now() + QUIET_MS
      await companion.setState(stage.number, text ? fromBase64(text) : stage.untouched)
    }
    if (windows.delete(stage.device)) {
      if (stage.window) await companion.show(stage.number)
      else report(`${stage.name} has no window of its own.`)
    }
  }

  /** The engine that plays what goes into a stage. A stage right after another plugin needs none. */
  async function ready(stage, place, frames) {
    if (place && !stage.words[9]) return
    stage.engine ??= await newEngine()
    const { engine, words, loaded } = stage
    for (const id of planSamples(words)) {
      if (id === FIRST_RENDER) {
        if (stage.room >= frames) continue
        if (!engine.begin(id, 2, frames)) throw Error('there is not enough memory')
        stage.room = frames
      } else if (!loaded.has(id)) {
        const sample = await audio.load(id)
        if (!sample) continue
        if (!engine.begin(id, sample.channels.length, sample.channels[0].length)) throw Error('there is not enough memory')
        for (const { at, parts } of chunks(sample.channels)) {
          engine.write(id, at, parts)
          await breathe()
        }
        loaded.add(id)
      }
    }
    if (stage.planned === words) return
    halt(engine)
    const code = engine.plan(words)
    if (code) throw Error(`the engine refused the track (code ${code})`)
    stage.planned = words
  }

  /** Starts at once and with silent effects, which an engine that is already playing does not. */
  function startAt(engine, seconds) {
    halt(engine)
    engine.x.bl_play(engine.handle, seconds)
  }

  function halt(engine) {
    // The second stop silences what still rings.
    engine.x.bl_stop(engine.handle)
    engine.x.bl_stop(engine.handle)
    engine.render(BLOCK)
  }

  function play(engine, frames) {
    const sides = [new Float32Array(frames), new Float32Array(frames)]
    for (let at = 0; at < frames; at += BLOCK) {
      engine.render(Math.min(BLOCK, frames - at))
      sides[0].set(engine.left, at)
      sides[1].set(engine.right, at)
    }
    return sides
  }

  async function render(track) {
    track.following = false
    const rate = audio.sampleRate()
    const chain = track.stages
    const last = chain.at(-1)
    if (!last) return
    if (!chain.some(usable) || !track.end) {
      if (track.sound) forget(track)
      for (const stage of chain) if (usable(stage)) setStatus(stage, STATUS.ready)
      return
    }
    for (const stage of chain) if (usable(stage)) setStatus(stage, STATUS.working)
    const frames = Math.ceil((track.end + TAIL_S) * rate)
    const old = track.sound
    const renew = !old || old.device !== last.device || old.channels[0].length < frames
    const room = Math.ceil(frames / (ROOM_S * rate)) * ROOM_S * rate
    const sound = renew
      ? { id: ++lastSound, device: last.device, rate, channels: [new Float32Array(room), new Float32Array(room)] }
      : old
    for (const [place, stage] of chain.entries()) await ready(stage, place, frames)
    const { position, playing } = audio.playhead()
    const follow = !renew && playing && Date.now() - track.turned < TURN_MS
    const from = renew ? 0 : Math.min(frames, Math.max(0, Math.floor((position + (playing ? AHEAD_S : 0)) * rate)))
    // What comes next first. Then all up to there once more from the start, and on for as long as an earlier sound may ring.
    const settled = await stretch(track, sound, from, frames, !renew, follow)
    if (settled === undefined) return
    if (settled && (await stretch(track, sound, 0, Math.min(frames, settled + TAIL_S * rate), !renew)) === undefined) return

    let end = frames
    while (end && Math.abs(sound.channels[0][end - 1]) <= SILENCE && Math.abs(sound.channels[1][end - 1]) <= SILENCE) end--
    sound.seconds = Math.max(track.end, end / rate)
    track.sound = sound
    if (renew) {
      await audio.provide(sound.id)
      if (track.gone) return
    }
    app.sound(last.device, sound.id, sound.seconds)
    if (renew && old) {
      if (old.device !== last.device) app.sound(old.device, 0, 0)
      // The plan that no longer needs it is on its way.
      later(() => audio.dropSample(old.id), 1000)
    }
    for (const stage of chain) if (usable(stage)) setStatus(stage, STATUS.ready)
    clearTimeout(track.timer)
    track.timer = later(() => store(track), STORE_MS)
  }

  /** How many frames to process now to stay just ahead of the playhead. Undefined once there is no turn to follow. */
  function due(track, done, rate) {
    const { position, playing } = audio.playhead()
    const frames = Math.ceil((position + lead) * rate) - done
    if (!playing || Date.now() - track.turned > TURN_MS || Math.abs(frames) > rate) return
    return frames < LEAST_STEP ? 0 : frames
  }

  /**
   * Processes one stretch of a track. With `follow` it stays just ahead of the playhead while the user turns a knob, and
   * starts writing where the playhead is by then. Resolves to the frame from which the sound has the plugins' settings of
   * now, or to nothing if something changed on the way, once some of it is done.
   */
  async function stretch(track, sound, from, to, live, follow = false) {
    if (from >= to) return from
    const { rate } = sound
    let joined = !follow
    let settled = from
    if (follow) lead = Math.max(LEAD_S, lead - LEAD_STEP_S)
    const chain = [...track.stages]
    const begin = Math.max(0, from - Math.round(SETTLE_S * rate))
    for (const [place, stage] of chain.entries()) {
      // A plugin that is drawing its knob is slow to do this. What still rings is put right at the end.
      if (usable(stage) && !follow) await companion.reset(stage.number)
      if (!place || stage.words[9]) startAt(stage.engine, begin / rate)
    }
    const [bpm, beatsPerBar] = chain[0].words.subarray(1, 3)
    let step = FIRST_STEP
    let fed = begin
    let done = begin
    while (done < to) {
      if (follow) {
        const frames = due(track, done, rate)
        track.following = follow = frames !== undefined
        if (frames === 0) {
          await new Promise((resolve) => later(resolve, PAUSE_MS))
          if (track.again || track.gone) return
          continue
        }
        step = frames ?? FIRST_STEP
      }
      let at = fed
      let sides = play(chain[0].engine, step)
      fed += step
      for (const [place, stage] of chain.entries()) {
        if (place && stage.words[9]) {
          for (const part of chunks(sides)) stage.engine.write(FIRST_RENDER, at + part.at, part.parts)
          sides = play(stage.engine, sides[0].length)
        }
        if (!usable(stage)) continue
        const { left, right } = await companion.process(stage.number, { left: sides[0], right: sides[1], at, bpm, beatsPerBar })
        // A plugin that looks ahead answers late. What it says about the time before the start is dropped.
        const early = Math.min(left.length, Math.max(0, begin - (at - stage.latency)))
        sides = [left.subarray(early), right.subarray(early)]
        at += early - stage.latency
        if (!sides[0].length) break
      }
      if (track.gone) return
      step = Math.min(audio.playhead().playing ? LAST_STEP_PLAYING : LAST_STEP, step * 2)
      if (!sides[0].length) continue
      if (!joined) {
        const { position, playing } = audio.playhead()
        from = settled = Math.max(at, Math.floor((position + (playing ? AHEAD_S : 0)) * rate))
        joined = from < at + sides[0].length
      }
      const first = Math.max(at, from)
      const limit = Math.min(at + sides[0].length, to)
      done = at + sides[0].length
      if (first < limit) {
        const parts = sides.map((data, side) => {
          const part = data.slice(first - at, limit - at)
          if (live && first === from) {
            const before = sound.channels[side]
            for (let i = 0; i < Math.min(BLEND, part.length); i++) part[i] = before[first + i] + ((part[i] - before[first + i]) * i) / BLEND
          }
          sound.channels[side].set(part, first)
          return part
        })
        if (live) {
          audio.patch(sound.id, first, parts).then((position) => {
            if ((position + SPARE_S) * rate > first) lead = Math.min(MOST_LEAD_S, lead + LEAD_STEP_S)
          })
        }
        if (follow) settled = done
        if (track.again) return
      }
    }
    return settled
  }

  function forget(track) {
    const { sound } = track
    track.sound = null
    if (!sound) return
    app.sound(sound.device, 0, 0)
    later(() => audio.dropSample(sound.id), 1000)
  }

  /** Something changed without a companion: the old result no longer belongs to the track. */
  function changedOffline(track) {
    track.again = true
    if (track.sound) {
      forget(track)
      for (const stage of track.stages) setStatus(stage, STATUS.offline)
    }
    recallAll(track)
  }

  function closeStage(stage) {
    stage.closed = true
    clearTimeout(stage.timer)
    windows.delete(stage.device)
    if (usable(stage)) companion?.close(stage.number).catch(() => {})
    stages.delete(stage.device)
  }

  async function keep(stage) {
    if (!companion || !usable(stage)) return
    const text = toBase64(await companion.state(stage.number))
    if (stage.closed || text === app.state(stage.device)) return
    if (!app.keep(stage.device, text)) {
      // The project is busy with a drag, or this is more than it can hold.
      if (text.length > 4_000_000) return report(`${stage.name} has more settings than a project can keep.`)
      stage.timer = later(() => settle(keep(stage)), KEEP_MS)
      return
    }
    // The plugin has these settings already.
    stage.stamp = app.list().find((row) => row.device === stage.device)?.stamp
  }

  const settle = (promise) => promise.catch((error) => companion && report(error.message))

  return {
    /** Compares the plugins of the project with what is processed. Call it whenever the project changed. */
    sync() {
      const rows = app.list()
      const wanted = new Map()
      for (const row of rows) wanted.set(row.track, [...(wanted.get(row.track) ?? []), row])
      const devices = new Set(rows.map((row) => row.device))
      for (const stage of [...stages.values()]) if (!devices.has(stage.device)) closeStage(stage)
      for (const [id, track] of tracks) {
        if (wanted.has(id)) continue
        track.gone = true
        forget(track)
        tracks.delete(id)
      }
      for (const [id, list] of wanted) {
        let track = tracks.get(id)
        if (!track) tracks.set(id, (track = { stages: [], sound: null, again: false, busy: null }))
        let changed = list.length !== track.stages.length
        const chain = list.map((row, place) => {
          let stage = stages.get(row.device)
          if (!stage) {
            stage = { device: row.device, plugin: row.plugin, name: row.name, stamp: row.stamp, loaded: new Set(), room: 0 }
            stages.set(row.device, stage)
            if (!companion) setStatus(stage, STATUS.offline)
          }
          changed ||= track.stages[place] !== stage
          const words = app.input(row.device)
          if (!sameWords(stage.words, words)) {
            stage.words = words
            changed = true
          }
          if (stage.stamp !== row.stamp) {
            stage.stamp = row.stamp
            stage.stale = changed = true
          }
          return stage
        })
        track.stages = chain
        track.end = list[0].end
        if (changed) track.fits = false
        if (changed && !companion) changedOffline(track)
        else if (changed) wake(track)
        // Opening a project forgets which sounds there are.
        else if (track.sound && !track.busy && list.at(-1).sound !== track.sound.id) app.sound(track.sound.device, track.sound.id, track.sound.seconds)
      }
      return rows.length > 0
    },

    /** Takes a paired companion and its plugins, or null once it is gone. */
    use(next, plugins = []) {
      installed = new Set(plugins.map((plugin) => plugin.id))
      const other = next !== companion
      companion = next
      for (const stage of stages.values()) {
        if (other) {
          stage.number = undefined
          stage.crashed = stage.refused = false
          if (!companion) setStatus(stage, [...tracks.values()].some((track) => track.sound && track.stages.includes(stage)) ? STATUS.stored : STATUS.offline)
        }
      }
      if (companion) for (const track of tracks.values()) if (other || track.stages.some((stage) => !usable(stage))) wake(track)
    },

    /** Handles an event of the companion. */
    onEvent({ event, plugin, latency }) {
      const stage = [...stages.values()].find((one) => usable(one) && one.number === plugin)
      if (!stage) return
      const track = [...tracks.values()].find((one) => one.stages.includes(stage))
      if (event === 'gone') {
        stage.number = undefined
        stage.crashed = true
        return setStatus(stage, STATUS.stopped)
      }
      if (event === 'changed') stage.latency = latency
      else if (event !== 'edit') return
      if (track) {
        track.fits = false
        if (event === 'edit') track.turned = Date.now()
        // Processing that follows the playhead picks an edit up by itself.
        if (event !== 'edit' || !track.following) wake(track)
      }
      if (event === 'edit' && Date.now() > (stage.quietUntil ?? 0)) {
        clearTimeout(stage.timer)
        stage.timer = later(() => settle(keep(stage)), KEEP_MS)
      }
    },

    /** Shows the window of a plugin, as soon as it is open. Starts a crashed one again. */
    show(device) {
      windows.add(device)
      const stage = stages.get(device)
      if (!stage || !companion) return
      if (stage.crashed || stage.refused) stage.crashed = stage.refused = false
      const track = [...tracks.values()].find((one) => one.stages.includes(stage))
      if (usable(stage)) settle(prepare(stage))
      else if (track) wake(track)
    },

    /** The processed sound of a track by its id, as a sample. */
    sample: (id) => [...tracks.values()].find((track) => track.sound?.id === id)?.sound,

    /** Resolves once nothing is being processed. */
    async settled() {
      while ([...tracks.values()].some((track) => track.busy)) await Promise.all([...tracks.values()].map((track) => track.busy))
    },

    /** The names of plugins in use that tracks play without. */
    unheard: () => [...stages.values()].filter((stage) => stage.status !== STATUS.ready && stage.status !== STATUS.stored).map((stage) => stage.name),
  }
}
