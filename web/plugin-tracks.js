// Runs tracks through plugins ahead of playback. See "Plugins on tracks" in docs/architecture.md.
import { rememberFailures } from './plugin-list.js'
import { portablePlan } from './plugin-sounds.js'
import { BEND, MODULATION, PEDAL, PRESSURE, movesIn, styleBefore } from './played-stream.js'
import { clockIn, clockOf, hasShortBars, toldBeats } from './plugin-clock.js'
import { breathe, chunks, firstMovedClip, firstNotes, planActiveAt, planNotes, planSamples, renameClips } from './wasm.js'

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
// A slow plugin must not keep a turned knob waiting for longer than this.
const LAST_STEP = 16384
const BLOCK = 4096
const BLEND = 64
const SILENCE = 1e-5
// Settings are kept once the user has let go of a knob for this long.
const KEEP_MS = 500
// `session.MAX_PLUGIN_TEXT`.
const MAX_TEXT = 40 * 1024 * 1024
// What plugins report right after they got settings is not the user's doing.
const QUIET_MS = 1000
// A result is stored once nothing has changed for this long.
const STORE_MS = 2000
// After a failure, sound is run past an open window again this much later.
const LOOK_AGAIN_MS = 1000
// How often to look whether the song has stopped, or the window is closed, while a track is only processed at the playhead.
const HELD_MS = 100
// A plugin that takes longer to open does not keep the others waiting. It may be showing a question of its own.
const OPEN_MS = 30000
// How long saving waits for the last settings of the plugins.
const FLUSH_MS = 3000
// What a hand does to a knob, for `app_plugin_turned`.
const [TOUCH, MOVE, RELEASE] = [0, 1, 2]
// A knob in a window follows its lane in steps of at least this much.
const LEAST_MOVE = 1e-4
// The sounds of launcher cells take at most this much memory. Those that play go first.
const MOST_CELL_BYTES = 2 ** 28
// A plugin of a group that answers too late this often gets more time, up to so many blocks.
const LATE_TIMES = 3
// What the way to the companion and back usually takes on top of what the browser asks for at once.
const SPARE_BLOCKS = 3
const MORE_LEAD = 2
const MOST_BLOCKS = 24
const BLOCK_FRAMES = 128
// Plugins that open at the same time. Each has its own process, and some take seconds.
const OPENERS = 4
// A long track is first processed for this long from where the song starts, so that no track keeps the others waiting.
const FIRST_S = 10
// The song may start with this much ready, if the rest is made faster than it plays. Playing slows that down.
const READY_S = 5
const SLOWER = 0.7
// How long the speed has to be measured, and how far processing may be from where it is needed.
const MEASURE_MS = 500
const ASTRAY_S = 1

export { movesIn }

/** Adds a range to a list of `[from, to]` in order, joined where they meet. */
export function addRange(list, from, to) {
  const near = list.filter(([a, b]) => a <= to && b >= from)
  const all = [Math.min(from, ...near.map(([a]) => a)), Math.max(to, ...near.map(([, b]) => b))]
  return [...list.filter((range) => !near.includes(range)), all].sort((a, b) => a[0] - b[0])
}

/** The first `[from, to]` up to `end` that a list of ranges lacks from `at` on, or else from the beginning. */
export function gapAfter(list, at, end) {
  const find = (from) => {
    for (const [a, b] of list) if (a <= from && b > from) from = b
    if (from < end) return [from, Math.min(end, ...list.map(([a]) => a).filter((a) => a > from))]
  }
  return find(at) ?? find(0)
}

/** Whether a song may start with `ready` seconds of sound, if a second of work makes `speed` seconds of the `left` that are missing. */
export const mayStart = (ready, left, speed) => speed > 0 && ready >= Math.max(READY_S, left * (1 / (speed * SLOWER) - 1))

export function toBase64(bytes) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(text)
}

const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
const digest = async (bytes) => hex(await crypto.subtle.digest('SHA-256', bytes))

// A plugin can have several MB of settings. Avoid building an array of individual characters.
export function fromBase64(text) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text)
  const raw = atob(text)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}
const sameWords = (a, b) => a?.length === b.length && a.every((x, i) => x === b[i])

/**
 * The notes of an instrument's plan as key presses in order of frame: `{ at, key, velocity }`, velocity 0 to let go. Only those of the
 * first track are its own; a layer has the tracks that it takes notes from behind it. As in the engine, a later note takes over its
 * key. A key is let go before anything is pressed on the same frame. The key switches of playing styles are marked with `style`.
 */
export function pressesOf(words, rate) {
  const all = []
  const last = new Map()
  for (const [start, end, key, velocity] of planNotes(words).slice(0, firstNotes(words))) {
    const at = Math.round(start * rate)
    const off = { at: Math.max(at + 1, Math.round(end * rate)), key, velocity: 0 }
    const held = last.get(key)
    if (held && held.at > at) held.at = at
    last.set(key, off)
    // Velocity 0 would let go.
    all.push(velocity === SWITCH ? { at, key, velocity: 1, style: true } : { at, key, velocity: Math.max(velocity, 1 / 127) }, off)
  }
  return all.sort((a, b) => a.at - b.at || Math.sign(a.velocity) - Math.sign(b.velocity))
}

// `session.SWITCH`, the velocity of a key switch, and for how many frames one is down that is sent again after a jump.
const SWITCH = 2
const SWITCH_FRAMES = 480

// `TEXTS` of app/plugin_lanes.blood.
const TEXTS = Array.from({ length: 1001 }, (_, i) => i / 1000)

const isWheel = ({ setting }) => setting === BEND || setting === MODULATION || setting === PRESSURE || setting === PEDAL

/**
 * `app` calls the `app_plugin_*` functions, `audio` is what `createAudio` returns, `newEngine()` resolves to an `Engine` at
 * the output's rate, `kept` is what `openRenders` returns, `later` is `setTimeout`, `most` is the memory for cells in bytes,
 * `song()` is the number of the open song, `lacking(silent, loose)` gets the tracks whose stored sound went to make room and those
 * whose sound found none, `openMs` is how long a plugin may take to open before the others go on,
 * and `flushMs` how long saving waits for the last settings of all plugins.
 */
export function createPluginTracks({ app, audio, newEngine, report, kept, song = () => 0, lacking = () => {}, portable, settings, fault = () => {}, later = setTimeout, most = MOST_CELL_BYTES, openMs = OPEN_MS, flushMs = FLUSH_MS }) {
  let companion = null
  let installed = new Set()
  let lastSound = FIRST_RENDER
  let lead = LEAD_S
  // The tracks being processed. `again` stops that at the next step, and `following` says that it picks up turns by itself.
  let batch = []
  let busy = null
  let again = false
  let following = false
  // Under way while sound runs past an open window for its meters.
  let watching = null
  // The tracks of that. `quit` stops it at the next step.
  let watched = []
  let quit = false
  // Whether something waits for the whole sound of every track, so that none may be kept back.
  let rushing = false
  let looking = false
  // The track whose plugins a launcher cell uses now.
  let celled = null
  // How many plugins open now, and what goes on once one of them has.
  let openers = 0
  const queue = []
  // Track id, 0 for the main track, to `{ stages, level, bus, end, sound, fits, dirty, turned }`; device id to its stage. `sound`
  // is the newest finished result, and `fits` says that it came from storage and nothing has changed since. A track goes
  // only into those of a higher level. `side` of a stage is the same for the track that its plugin listens to.
  const tracks = new Map()
  const stages = new Map()
  // Clip id and tempo to `{ id, track, seconds, once, words, sound, dirty, left }`. `sound` is one cycle, `dirty`
  // says that it does not have the plugins as they are now, and `left` that there was no memory for it.
  const cells = new Map()
  // The cells that play or come next.
  let live = []
  let queued = []
  // Whether the song has cells, whether the engine mixes live, and whether anything was played by hand yet.
  let hasCells = false
  let mixing = false
  let byHand = false
  // The places where groups, returns and the main track send their sound to plugins, as `arrange` last told the engine, and
  // how many blocks an answer may take.
  let reached = '[]'
  let blocks = 0
  // Whether the song stands still and nothing plays live.
  let atRest = true
  let halted = false
  let toldOffline = false
  let toldHands = false
  let toldClock = false
  // How many blocks plugins have processed, which tells that they get on.
  let steps = 0
  // Where Play would start, in seconds, and where the first pieces of long tracks were begun.
  let startsAt = 0
  let firstAt = 0
  // The parts of long tracks that are being filled, and how many seconds of sound a second of work makes.
  let filling = null
  let speed = 0
  const windows = new Set()
  // Sample id to the digest of its audio, by which stored results are found again.
  const prints = new Map()

  let toldLacking = ''
  /** Tells which tracks lack a stored sound because there was no room, once for each change. */
  function tellLacking() {
    const all = [...tracks.values()].filter((track) => !track.gone)
    const lists = [all.filter((track) => track.removed && !track.sound && (!companion || track.stages.some((stage) => stage.status === STATUS.missing))), all.filter((track) => track.loose && track.sound)].map((list) => list.map(({ id }) => id))
    const text = JSON.stringify(lists)
    if (text === toldLacking) return
    toldLacking = text
    lacking(...lists)
  }
  const ownerOf = (track) => ({ song: song(), track: track.id })

  function setStatus(stage, status) {
    if (stage.status === status) return
    stage.status = status
    app.status(stage.device, status)
  }

  // The project keeps its plugin and its last good settings. Only the failed process is left out.
  // Count by class, since the next song can give the same device number to a different plugin.
  const saved = settings?.get('pluginCrashes')
  const failures = new Map(Array.isArray(saved) ? saved.filter(row =>
    Array.isArray(row) && typeof row[0] === 'string' && (row[1] === 1 || row[1] === 2)) : [])
  function countFailure(id, count) {
    failures.set(id, count)
    settings?.set('pluginCrashes', [...failures])
  }

  function bypass(stage, repeated = false) {
    if (stage.closed || stage.crashed) return
    if (!repeated) {
      countFailure(stage.plugin, Math.min(2, (failures.get(stage.plugin) ?? 0) + 1))
      rememberFailures(settings, [stage.plugin])
    }
    stage.number = stage.settings = stage.worded = undefined
    stage.crashed = true
    stage.shown = stage.edited = false
    windows.delete(stage.device)
    clearTimeout(stage.timer)
    letGo(stage)
    setStatus(stage, STATUS.stopped)
    fault(stage.device, stage.name, repeated)
    const track = [...tracks.values()].find(one => one.stages.includes(stage))
    if (!track || repeated) return
    track.fits = false
    // The rest of a long track would stay silent.
    if (track.sound?.have) forget(track)
    if (track.lent) takeBack(track)
    for (const cell of cells.values()) if (tracks.get(cell.track) === track && cell.sound?.ready) forgetCell(cell)
    wake(track)
    wakeCells(track)
    arrange()
  }

  // Only a plugin that is played by hand has its track to itself.
  const blocked = (track) => track.gone || track.live
  const usable = (stage) => stage.number !== undefined
  const framesOf = (track) => Math.ceil((track.end + TAIL_S) * audio.sampleRate())
  /** The separate outputs that the instrument of a track gives, as `[track, pair]`. One that crashed gives none. */
  const outputsOf = ({ stages: [instrument] }) => (instrument && usable(instrument) ? (instrument.routes ?? []).filter(([, pair]) => pair < instrument.names?.length) : [])
  /** Whether a track needs a sound of its own first, rather than changes in the one it has. */
  const needsNew = (track) =>
    !track.sound || track.sound.borrowed > 0 || track.sound.routes !== track.routes || (track.sound.outputs?.length ?? 0) !== outputsOf(track).length || track.sound.device !== track.stages.at(-1)?.device || track.sound.channels[0].length < framesOf(track)

  /** Whether a plugin gets the sound of the track that it listens to. */
  const hears = (stage) => !!stage.side && usable(stage) && stage.listening

  // A null slot keeps the index of each subsequent plugin in the chain.
  function liveInputs(chain) {
    if (!companion?.sides || !chain.some(hears)) return {}
    return { sources: chain.map((stage) => hears(stage) ? stage.input : null) }
  }

  /** The tracks whose sounds go into a track, those inside a group or all for the main track, or into what its plugins listen to. */
  function before(track) {
    const ids = new Set(track.stages.flatMap((stage) => [...stage.sounds, ...(stage.side?.sounds ?? [])]))
    return [...tracks.values()].filter((other) => other !== track && other.sound && (ids.has(other.sound.id) || other.sound.outputs?.some((pair) => ids.has(pair.id))))
  }

  const shows = (track) => track.stages.some((stage) => stage.shown)
  /** Whether only pieces of a long track are processed. `have` of its sound lists them, in frames. */
  const inPieces = (track) => !!track.sound?.have && !needsNew(track)
  const heardAt = () => (audio.playhead().playing ? audio.playhead().position : startsAt)
  const rests = (track) => Date.now() < track.restUntil

  /**
   * While the song plays, a changed track whose window is open is only processed just ahead of the playhead, with all it goes
   * into, so that the window shows what is heard. The rest follows in `catchUp`. False if that is not possible now.
   */
  function hold(track) {
    if (rushing || !companion || !audio.playhead().playing || !(track.behind || shows(track))) return false
    const list = [track]
    for (let i = 0; i < list.length; i++) {
      for (const other of tracks.values()) if (!list.includes(other) && !needsNew(other) && !blocked(other) && before(other).includes(list[i])) list.push(other)
    }
    if (list.some((one) => blocked(one) || needsNew(one) || rests(one) || one === celled || inPieces(one) || (busy && batch.includes(one)))) return false
    for (const one of list) Object.assign(one, { behind: true, dirty: false, fits: false })
    for (const one of tracks.values()) if (one.live && before(one).some((other) => list.includes(other))) one.dirty = true
    if (watching) quit = true
    else watch()
    keepUp()
    return true
  }

  /** Whether processing just ahead of the playhead takes over by itself what is turned on a track now. */
  const followed = (track) => (following && batch.includes(track)) || (track.behind && !quit && watched.includes(track))

  /** Processes all of the tracks that `hold` has kept back. */
  function catchUp() {
    for (const track of tracks.values()) {
      if (!track.behind) continue
      track.behind = false
      wake(track)
    }
  }

  /** A track has to be processed again. What is under way starts again if it is about the same sound, or can be heard. */
  function wake(track, from = 0) {
    track.from = batch.includes(track) ? 0 : track.dirty ? Math.min(track.from ?? 0, from) : from
    track.dirty = true
    if (track.sound?.have) track.sound.have = []
    if (!track.live && hold(track)) return
    if (watched.includes(track)) quit = true
    if (track.live) return
    if (batch.includes(track) || (track.sound && audio.playhead().playing)) again = true
    start()
  }

  function start() {
    // Let sync finish collecting tracks before the first one takes an opening slot.
    busy ??= Promise.resolve().then(work).finally(() => {
      busy = null
      following = false
      batch = []
      celled = null
    })
  }

  /** A window can wait for what is heard: resolves once it has given back the plugins of these tracks, or is undefined if they are free. */
  function release(list) {
    if (!list.some((track) => watched.includes(track))) return
    quit = true
    return watching
  }

  async function work() {
    for (;;) {
      const using = companion
      again = false
      following = false
      celled = null
      batch = []
      for (const track of tracks.values()) if (track.dirty) hold(track)
      batch = next()
      if (!batch.length) {
        const cell = nextCell()
        if (!cell) return
        celled = tracks.get(cell.track)
        const freed = release([celled])
        if (freed) {
          await freed
          continue
        }
        await workOnCell(cell, using)
        continue
      }
      const freed = release(batch)
      if (freed) {
        await freed
        continue
      }
      // Groups and Main must start with the earliest change among their inputs.
      const first = Math.min(...batch.filter((track) => track.dirty).map((track) => track.from ?? 0))
      for (const track of batch) {
        track.reuseUntil = first
        track.from = 0 // an interrupted pass must be redone
        track.dirty = false
      }
      try {
        if (using) await process(batch)
        else for (const track of batch) await recallAlone(track)
      } catch (error) {
        const { track } = error
        // A crash already asked for a new pass without the failed plugin.
        if (using === companion && !again && !(track && blocked(track))) {
          report(`A track could not be played through its plugins: ${error.message}`)
          for (const stage of track?.stages ?? []) setStatus(stage, STATUS.refused)
          if (track?.sound?.have) forget(track)
          batch = track ? batch.filter((other) => other !== track) : []
        }
        again = true
      }
      if (again) for (const track of batch) track.dirty = true
      // A finished sound changes what goes into the groups around its track.
      sync()
    }
  }

  /**
   * A finished track plays from its sound, so nothing goes through its plugins any more and their meters would stand still.
   * While one shows its window and the song plays, the track goes through them once more just ahead of the playhead, and
   * what comes out is dropped, unless something has changed. Other tracks may be processed meanwhile, which takes minutes in
   * a large song.
   */
  function watch() {
    steer()
    if (audio.playhead().playing) showLanes()
    if (!companion || !audio.playhead().playing) return
    const free = (track) => track !== celled && !batch.includes(track) && !blocked(track) && !needsNew(track) && !rests(track)
    const list = [...tracks.values()].filter((track) => (track.behind || shows(track)) && free(track)).sort((a, b) => a.level - b.level)
    if (watching) {
      // Another window has opened.
      if (list.some((track) => !watched.includes(track))) quit = true
      return
    }
    if (!list.length) return
    quit = false
    watched = list
    watching = look(list)
      .catch(() => {
        for (const track of list) track.restUntil = Date.now() + LOOK_AGAIN_MS
      })
      .finally(() => {
        watching = null
        watched = []
        keepUp()
      })
  }

  /** Looks again and again whether what `hold` kept back can be processed whole by now. */
  function keepUp() {
    if (looking || ![...tracks.values()].some((track) => track.behind)) return
    looking = true
    later(() => {
      looking = false
      const behind = [...tracks.values()].filter((track) => track.behind)
      if (!companion || !audio.playhead().playing || !behind.some(shows) || behind.some((track) => rests(track) || blocked(track))) catchUp()
      keepUp()
    }, HELD_MS)
  }

  /** Moves the knobs in open windows to where the lanes have them at the playhead. */
  function showLanes() {
    const rate = audio.sampleRate()
    const at = Math.round(audio.playhead().position * rate)
    for (const stage of stages.values()) {
      if (!stage.shown || !companion || !usable(stage)) continue
      const lanes = stage.moves.filter((move) => !isWheel(move) && !stage.hands.has(move.setting))
      if (lanes.length && !companion.hands) tellHands()
      if (!companion.hands) continue
      const knobs = movesIn(lanes, at, 1, rate).filter(({ setting, value }) => !(Math.abs(stage.followed.get(setting) - value) < LEAST_MOVE))
      if (!knobs.length) continue
      for (const { setting, value } of knobs) stage.followed.set(setting, value)
      companion.follow(stage.number, knobs).catch(() => {})
    }
  }

  function tellHands() {
    if (!toldHands) report('Knobs in the windows of plugins can write automation and follow it with a newer Bloodline Companion.')
    toldHands = true
  }

  /** What a hand does to a knob in the window of a plugin. True while that writes its lane, which then stays silent. */
  function turn(stage, setting, phase, value) {
    let hand = stage.hands.get(setting)
    if (!hand) {
      if (phase === RELEASE) return false
      stage.hands.set(setting, (hand = {}))
    }
    clearTimeout(hand.timer)
    hand.touched ||= phase === TOUCH
    hand.value = value ?? hand.value
    // Once it is let go, the window has to hear again where the lane is.
    stage.followed.delete(setting)
    const writes = app.turned(stage.device, setting, phase, hand.value)
    const track = [...tracks.values()].find((one) => one.stages.includes(stage))
    // The value stays until the song stops, and `sync` ends it then.
    hand.stays = phase === RELEASE && writes && app.stays(stage.device, setting)
    if (hand.stays) return true
    if (phase === RELEASE) {
      stage.hands.delete(setting)
      if (!stage.written.delete(setting) && !hand.wrote) return false
      // What was not written is a setting like any other.
      if (!writes) edited(stage)
      if (track) stir(track)
      sync()
      return writes
    }
    // Some plugins do not say when a hand comes and goes.
    if (!hand.touched) hand.timer = later(() => turn(stage, setting, RELEASE), KEEP_MS)
    if (writes) {
      hand.wrote = true
      stage.written.set(setting, hand.value)
    } else if (!stage.written.delete(setting)) return false
    if (track) {
      relane(track)
      stir(track)
    }
    return writes
  }

  function letGo(stage) {
    for (const setting of [...stage.hands.keys()]) turn(stage, setting, RELEASE)
  }

  /** A track sounds different because of a hand, which processing that follows the playhead picks up by itself. */
  function stir(track) {
    track.fits = false
    track.turned = Date.now()
    if (!followed(track)) wake(track)
  }

  function edited(stage) {
    stage.edited = true
    clearTimeout(stage.timer)
    stage.timer = later(() => settle(keep(stage)), KEEP_MS)
  }

  async function look(list) {
    const parts = []
    for (const track of list) {
      const frames = framesOf(track)
      if (track.behind) for (const stage of track.stages) await blame(track, () => prepare(stage))
      for (const [place, stage] of track.stages.entries()) await ready(stage, place, frames)
      if (track.behind) for (const stage of track.stages) if (usable(stage)) setStatus(stage, STATUS.ready)
      parts.push({ track, sound: track.sound, frames, chain: [...track.stages], watched: true, dropped: !track.behind })
    }
    const { position } = audio.playhead()
    await stretch(parts, Math.floor(position * audio.sampleRate()), Infinity, true, true)
  }

  /** What to process now: what is heard already and has changed, with all it goes into, before anything new. */
  function next() {
    const all = [...tracks.values()].filter((track) => track.dirty && !blocked(track))
    const waiting = all.filter((track) => !companion || !inPieces(track))
    if (companion) {
      const changed = waiting.filter((track) => !needsNew(track) && !track.fits)
      for (let i = 0; i < changed.length; i++) {
        for (const track of tracks.values()) {
          if (!changed.includes(track) && !track.behind && !needsNew(track) && !blocked(track) && before(track).includes(changed[i])) changed.push(track)
        }
      }
      // One that is lent to what plays live hears of it later.
      for (const track of tracks.values()) if (track.live && before(track).some((other) => changed.includes(other))) track.dirty = true
      for (const track of changed) track.fits = false
      if (changed.length) return changed.sort((a, b) => a.level - b.level)
    }
    if (!waiting.length) {
      // Once all have their first piece, the rest of all of them together, with what they go into.
      for (let i = 0; i < all.length; i++) {
        for (const track of tracks.values()) {
          if (all.includes(track) || track.behind || needsNew(track) || blocked(track) || !before(track).includes(all[i])) continue
          track.sound.have ??= []
          track.fits = false
          all.push(track)
        }
      }
      return all.sort((a, b) => a.level - b.level)
    }
    const level = Math.min(...waiting.map((track) => track.level))
    const group = waiting.filter((track) => track.level === level)
    if (group.length < 2) return group
    const { position } = audio.playhead()
    const now = [], later = [], muted = []
    for (const track of group) {
      if (track.muted) muted.push(track)
      else if (planActiveAt(track.stages[0].words, position)) now.push(track)
      else later.push(track)
    }
    return [...now, ...later, ...muted]
  }

  /** Whether the companion is too old for the lanes or the wheels of a plugin, and for its second input or tempo changes. */
  const leavesOut = (stage) => (stage.moves.length > 0 && !companion?.settings) || (stage.moves.some(isWheel) && !companion?.wheels)
  /** Whether plugins heard longer bars than the song has when `made` was made, and the companion can tell them the right ones now. */
  const heardLongBars = (stages, words, made) => !!companion?.shortBars && !made?.shortBars && stages.every((stage) => installed.has(stage.plugin)) && hasShortBars(words)
  const leavesOutSong = (stage) => !!(stage.side || stage.clock) && !companion?.sides

  /**
   * The lanes of a plugin, with those that a hand writes standing where the hand is. A wheel that the plugin has seen before
   * rests where the song does not use it.
   */
  function movesOf(stage) {
    if (!companion.settings) return []
    const written = [...stage.written].map(([setting, value]) => ({ setting, points: [0, value] }))
    const moves = [...stage.moves.filter((move) => !stage.written.has(move.setting)), ...written]
    if (!companion.wheels) return moves.filter((move) => !isWheel(move))
    for (const move of stage.moves) if (isWheel(move)) stage.wheeled.add(move.setting)
    const resting = [...stage.wheeled].filter((setting) => !stage.moves.some((move) => move.setting === setting))
    return [...moves, ...resting.map((setting) => ({ setting, points: [0, setting === BEND ? 0.5 : 0] }))]
  }

  /** Opens the plugins of some tracks and processes them. New sounds do not wait for each other: the first one done is heard. */
  async function process(list) {
    if (!list.every(needsNew)) return processTogether(list)
    const opening = new Set(list)
    await allOf(list.map(async (track) => {
      try {
        await processTogether([track])
      } finally {
        opening.delete(track)
      }
      // A plugin that takes long to open, or never does, does not hold up the others.
      const waits = () => !again && !track.gone && inPieces(track) && [...opening].some((other) => other.stages.some((stage) => stage.opening && !stage.refused))
      while (waits() && (await goOn(track)));
      // One that was cut short still needs its sound.
      if (!needsNew(track)) batch = batch.filter((other) => other !== track)
    }))
  }

  /** Waits for all of them, because none may go on by itself after an error. */
  async function allOf(promises) {
    const failed = (await Promise.allSettled(promises)).find(({ status }) => status === 'rejected')
    if (failed) throw failed.reason
  }

  /** Processes what no stored result fits. */
  async function processTogether(list) {
    const open = []
    // A matching render can play even while its plugin is in the queue or showing a dialog.
    const opening = list.flatMap((track) => track.stages.map((stage) => blame(track, () => inTurn(() => prepare(stage)))))
    const stored = list.filter((track) => !track.sound && !track.stages.some((stage) => stage.crashed)).map((track) => blame(track, () => recall(track)))
    await allOf([...opening, ...stored])
    for (const track of list) {
      await blame(track, async () => {
        // A stored result that still fits saves the work.
        // The stored result has the plugin that has just crashed in it.
        if (track.stages.some((stage) => stage.crashed)) track.fits = false
        if (track.fits || (portable && !track.sound && (await recall(track, true)))) {
          for (const stage of track.stages) if (track.sound?.portable || stage.status !== STATUS.missing) setStatus(stage, track.sound?.portable || !usable(stage) ? STATUS.stored : STATUS.ready)
        } else if (!track.stages.some(usable) || !track.end) {
          if (track.sound) forget(track)
          for (const stage of track.stages) if (usable(stage)) setStatus(stage, STATUS.ready)
        } else open.push(track)
      })
    }
    if (open.length) await render(open.filter((track) => !track.gone))
  }

  /** Runs at most `OPENERS` at a time. The others wait in the order in which they came. */
  async function inTurn(run) {
    if (openers < OPENERS) openers++
    else await new Promise((resolve) => queue.push(resolve))
    try {
      return await run()
    } finally {
      // Its place goes to the next one.
      if (queue.length) queue.shift()()
      else openers--
    }
  }

  /** Says in an error which track it is about. */
  async function blame(track, run) {
    try {
      return await run()
    } catch (error) {
      throw Object.assign(error, { track })
    }
  }

  /** Names a result by all that goes into it: the plans, the audio in them, the plugins and their settings. */
  async function keyOf(track, file = false) {
    const parts = [file ? 'portable-1' : audio.sampleRate(), track.end]
    for (const { plugin, stamp, words, moves, side, clock } of track.stages) {
      // Sounds of other tracks have a new number each time, so what they are made of stands for them.
      if (moves.length) parts.push(JSON.stringify(moves))
      // Earlier versions of the app told plugins only the first tempo.
      if (clock) parts.push('clock')
      parts.push(plugin, stamp)
      for (const one of side ? [words, side.words] : [words]) parts.push(await digest(file ? portablePlan(one) : renameClips(one, (id) => (id > FIRST_RENDER ? 0 : id))))
      for (const id of [...planSamples(words), ...(side ? planSamples(side.words) : [])]) {
        if (id === FIRST_RENDER) continue
        if (id > FIRST_RENDER) {
          const other = [...tracks.values()].find((one) => one.sound?.id === id)
          const key = other && (await keyOf(other, file))
          if (!key) return
          parts.push(key)
          continue
        }
        const name = file ? `file-${id}` : id
        if (!prints.has(name)) {
          const sample = file && portable?.sample ? await portable.sample(id) : await audio.load(id)
          if (!sample) return
          const sides = await Promise.all(sample.channels.map(digest))
          prints.set(name, file ? [sample.rate, ...sides].join() : sides.join())
        }
        parts.push(prints.get(name))
      }
    }
    return digest(new TextEncoder().encode(parts.join('\n')))
  }

  /**
   * Uses the stored result of a track. False if there is none that fits. The sound from a file is only for a plugin that is
   * not there, or that did not open: `tried` says that all had their turn.
   */
  async function recall(track, tried = false) {
    if (track.routes) return false
    const key = await keyOf(track)
    let found = key && (await kept.get(key, ownerOf(track)))
    if (found && heardLongBars(track.stages, track.stages[0].words, found)) found = undefined
    track.removed = !!key && !found && !!kept.wasRemoved?.(key)
    if (portable && (!companion || track.stages.some((stage) => (tried ? !usable(stage) : !installed.has(stage.plugin))))) {
      const records = await portable.read()
      if (records?.length) {
        const fingerprint = await keyOf(track, true)
        const row = records.find((item) => item.data && item.key === fingerprint)
        if (row) found = await portable.decode(row, audio.sampleRate())
      }
    }
    if (!found || track.gone || again) return false
    // It was made without a plugin that is there now.
    if (found.missing?.some((plugin) => installed.has(plugin))) return false
    const sound = { ...found, id: ++lastSound, device: track.stages.at(-1).device }
    track.sound = sound
    track.key = key
    track.fits = true
    await audio.provide(sound.id)
    if (track.gone) return false
    app.sound(sound.device, sound.id, sound.seconds)
    sound.given = true
    return true
  }

  /** Stores the result of a track, unless it changes again or a plugin failed. */
  async function store(track) {
    if (track.routes) return
    if (track.gone || track.dirty || track.behind || batch.includes(track) || !track.sound || track.sound.have || !track.stages.every((stage) => stage.status === STATUS.ready || stage.status === STATUS.missing)) return
    // What a hand is writing is not in the project yet.
    if (track.stages.some((stage) => stage.written.size)) return
    // An older companion has left something out.
    if (track.stages.some((stage) => usable(stage) && (leavesOut(stage) || leavesOutSong(stage)))) return
    const { sound } = track
    const key = await keyOf(track)
    if (!key || key === track.key || track.gone || track.dirty || track.behind || batch.includes(track)) return
    const frames = Math.ceil(sound.seconds * sound.rate)
    const fits = await kept.put(key, { rate: sound.rate, seconds: sound.seconds, shortBars: !!companion?.shortBars, channels: sound.channels.map((data) => data.slice(0, frames)), missing: track.stages.filter((stage) => !usable(stage)).map((stage) => stage.plugin) }, ownerOf(track))
    track.loose = fits === false
    tellLacking()
    if (track.loose) return
    if (portable && track.stages.every(usable) && !track.gone) {
      const fingerprint = await keyOf(track, true)
      if (fingerprint && !track.gone && !track.dirty) await portable.remember(track.id, key, fingerprint)
    }
    if (track.key) await kept.drop(track.key)
    track.key = key
  }

  const cycleId = (row) => `${row.cell}@${row.bpm}`
  function priority(cell) {
    if (queued.includes(cell.id) && cell.preferred) return 5
    if (live.includes(cell.id)) return cell.playing ? 4 : cell.preferred ? 3 : 1
    return cell.preferred ? 2 : 0
  }
  const rounds = (cell) => (cell.once ? 1 : 2)
  // As the engine rounds it.
  const cycleOf = (cell) => Math.floor(cell.seconds * audio.sampleRate() + 0.5001)
  const bytesOf = (cell) => cycleOf(cell) * 8
  const chainOf = (cell) => tracks.get(cell.track)?.stages ?? []
  const misfits = (cell) => !cell.sound || cell.sound.device !== chainOf(cell).at(-1)?.device || cell.sound.channels[0].length !== cycleOf(cell)
  // With the sound of a cell the engine leaves out the devices before the last plugin on its track. The clips of the song
  // must do without them too, so they go first.
  const allowed = (track) => track.sound || !track.end

  /** The cell to work on next: those without any sound first, then those that have changed. The ones that play lead. */
  function nextCell() {
    const all = [...cells.values()].filter((cell) => tracks.has(cell.track))
    for (const cell of all) if (cell.sound && !allowed(tracks.get(cell.track))) forgetCell(cell)
    const waiting = all.filter((cell) => !cell.obsolete && !cell.stretching && !cell.left && allowed(tracks.get(cell.track)) && (!tracks.get(cell.track).behind || live.includes(cell.id)))
    waiting.sort((a, b) => priority(b) - priority(a))
    return waiting.find(misfits) ?? waiting.find((cell) => cell.dirty && !blocked(tracks.get(cell.track)))
  }

  /** The stages of a cell's track with the cell in place of the song. They share the plugins, but no engine. */
  function stagesOf(cell, wet) {
    return chainOf(cell).map((stage, place) => {
      stage.held ??= new Set()
      stage.wheeled ??= new Set()
      // Process this cycle with its own side engine. Never advance the song renderer.
      const side = stage.side && { words: stage.side.words, sounds: stage.side.sounds, loaded: new Set(), room: 0 }
      const own = { words: cell.words[place], moves: stage.instrument ? cell.moves : [], written: new Map(), side, clock: clockOf(cell.words[place], companion?.shortBars), sounds: [], loaded: new Set(), room: 0, engine: undefined, planned: undefined }
      return Object.assign(Object.create(stage), own, wet ? {} : { number: undefined })
    })
  }

  /** One cycle of a cell through the devices of its track, and with `wet` through the plugins too. Nothing if it was cut short. */
  async function cycle(cell, wet) {
    const rate = audio.sampleRate()
    const [length, frames] = [cycleOf(cell), cycleOf(cell) * rounds(cell)]
    const track = { stages: stagesOf(cell, wet) }
    for (const [place, stage] of track.stages.entries()) await ready(stage, place, frames + TAIL_S * rate)
    const sound = { rate, channels: [new Float32Array(frames), new Float32Array(frames)] }
    if ((await stretch([{ track, sound, frames, chain: track.stages }], 0, Infinity, false)) === undefined) return
    // The second time round begins with what still rings from the end.
    return sound.channels.map((data) => data.slice(frames - length))
  }

  const cellKey = (cell) => keyOf({ stages: stagesOf(cell, true), end: cell.seconds })

  /** Gives a cell its sound, in the place of the one it has if that is as long. A cell that plays goes on. */
  async function setCell(cell, channels, ready) {
    const { device } = chainOf(cell).at(-1)
    const old = cell.sound
    if (misfits(cell)) {
      cell.sound = { id: ++lastSound, device, rate: audio.sampleRate(), seconds: cell.seconds, channels, ready }
      await audio.provide(cell.sound.id)
      if (cells.get(cell.slot) !== cell) return
      if (old && old.device !== device) app.cellSound(cell.id, old.device, 0, 0, false, cell.bpm)
      if (old) later(() => audio.dropSample(old.id), 1000)
    } else {
      for (const [side, data] of channels.entries()) old.channels[side].set(data)
      old.ready = ready
      audio.patch(old.id, 0, channels)
    }
    app.cellSound(cell.id, device, cell.sound.id, cell.sound.seconds, ready, cell.bpm)
    if (ready) {
      for (const other of cells.values()) {
        if (other.id !== cell.id || !other.obsolete) continue
        cells.delete(other.slot)
        forgetCell(other)
      }
    }
  }

  function forgetCell(cell) {
    const { sound } = cell
    cell.sound = null
    cell.dirty = true
    if (!sound) return
    app.cellSound(cell.id, sound.device, 0, 0, false, cell.bpm)
    later(() => audio.dropSample(sound.id), 1000)
  }

  /** Whether there is memory for a cell. One that plays takes it from those that do not. */
  function hasRoom(cell) {
    const held = [...cells.values()].filter((other) => other !== cell && other.sound)
    if (bytesOf(cell) > most) return false
    let used = held.reduce((sum, other) => sum + other.sound.channels[0].byteLength * 2, bytesOf(cell))
    if (used > most) {
      held.sort((a, b) => a.sound.id - b.sound.id)
      for (const other of held) {
        if (used <= most) break
        if (!other.obsolete && priority(other) >= priority(cell)) continue
        used -= other.sound.channels[0].byteLength * 2
        forgetCell(other)
        other.left = true
      }
    }
    return used <= most
  }

  async function workOnCell(cell, using) {
    const { words } = cell
    const same = () => cells.get(cell.slot) === cell && cell.words === words
    try {
      if (misfits(cell) || !using) {
        cell.left = !hasRoom(cell)
        if (cell.left) return cell.sound && forgetCell(cell)
        const key = await cellKey(cell)
        // A turn of a knob that is not in the project yet is not in the key either.
        const found = key && !chainOf(cell).some((stage) => stage.edited || stage.crashed) ? await kept.get(key, ownerOf({ id: cell.track })) : undefined
        const fits = found?.channels[0].length === cycleOf(cell) && !heardLongBars(chainOf(cell), words[0], found)
        const channels = fits ? found.channels : await cycle(cell, false)
        if (!channels || !same()) return
        cell.key = fits ? key : undefined
        cell.shortBars = fits && found.shortBars
        cell.dirty = !fits && !!using
        return await setCell(cell, channels, fits)
      }
      cell.dirty = false
      const chain = chainOf(cell)
      // The lanes of the song may have left a knob anywhere.
      for (const stage of chain) {
        if (stage.moves.some((move) => !isWheel(move))) stage.stale = true
        await prepare(stage)
      }
      if (!chain.some(usable)) return
      const channels = await cycle(cell, true)
      if (!same()) return
      if (!channels) return void (cell.dirty = true)
      cell.shortBars = !!using.shortBars
      await setCell(cell, channels, chain.every(usable))
      clearTimeout(cell.timer)
      cell.timer = later(() => settle(storeCell(cell)), STORE_MS)
    } catch (error) {
      if (cells.get(cell.slot) !== cell) return
      const track = tracks.get(cell.track)
      cell.dirty = true
      // A crash leaves this cell waiting for a pass with the surviving plugins.
      if (using !== companion || (track && blocked(track)) || error.crashed || track?.stages.some(stage => stage.crashed && error.message === 'The plugin crashed.')) return
      report(`A launcher cell could not be played through its plugins: ${error.message}`)
      cell.dirty = false
      if (misfits(cell)) cell.left = true
    }
  }

  async function storeCell(cell) {
    const fine = () => cells.get(cell.slot) === cell && !cell.stretching && !cell.dirty && cell.sound?.ready && chainOf(cell).every((stage) => stage.status === STATUS.ready && !stage.edited)
    if (!fine()) return
    const key = await cellKey(cell)
    if (!key || key === cell.key || !fine()) return
    await kept.put(key, { rate: cell.sound.rate, seconds: cell.sound.seconds, shortBars: !!cell.shortBars, channels: cell.sound.channels.map((data) => data.slice()) }, ownerOf({ id: cell.track }))
    // A copy of the cell may still use the older one.
    if (cell.key && ![...cells.values()].some((other) => other !== cell && other.key === cell.key)) await kept.drop(cell.key)
    cell.key = key
  }

  /** The plugins of a track sound different now. */
  function wakeCells(track) {
    let any = false
    for (const cell of cells.values()) if (tracks.get(cell.track) === track) any = cell.dirty = true
    if (any) start()
  }

  /** Compares the launcher cells of the project with what is prepared. */
  function syncCells() {
    const rows = app.cells()
    const wanted = new Set(rows.map(cycleId))
    const remaining = new Set(rows.map((row) => row.cell))
    const ready = new Set(rows.filter((row) => cells.get(cycleId(row))?.sound?.ready).map((row) => row.cell))
    for (const [id, cell] of cells) {
      if (wanted.has(id)) continue
      clearTimeout(cell.timer)
      if (remaining.has(cell.id) && cell.sound?.ready && !ready.has(cell.id)) {
        cell.obsolete = true
        continue
      }
      cells.delete(id)
      if (remaining.has(cell.id)) forgetCell(cell)
      else if (cell.sound) later(() => audio.dropSample(cell.sound.id), 1000)
    }
    let changed = false
    for (const row of rows) {
      const slot = cycleId(row)
      let cell = cells.get(slot)
      if (!cell) cells.set(slot, (cell = { id: row.cell, slot, bpm: row.bpm }))
      if (cell.left && (cell.playing !== row.playing || cell.preferred !== row.preferred)) {
        cell.left = false
        changed = true
      }
      Object.assign(cell, { preferred: row.preferred, playing: row.playing, stretching: row.stretching, obsolete: false })
      if (row.stretching) {
        cell.words = undefined
        continue
      }
      Object.assign(cell, { track: row.track, seconds: row.seconds, once: row.once })
      const words = chainOf(cell).map((stage) => app.cellInput(cell.id, stage.device, cell.bpm))
      const moves = row.moves ?? []
      const turned = JSON.stringify(cell.moves) !== JSON.stringify(moves)
      cell.moves = moves
      if (turned || cell.words?.length !== words.length || words.some((list, i) => !sameWords(cell.words[i], list))) {
        cell.words = words
        cell.dirty = changed = true
        cell.left = false
      } else if (cell.sound && !misfits(cell) && row.sound !== cell.sound.id) {
        // Opening a project forgets which sounds there are.
        app.cellSound(cell.id, cell.sound.device, cell.sound.id, cell.sound.seconds, cell.sound.ready, cell.bpm)
      }
    }
    if (changed) start()
  }

  /** Looks for a stored result while there is no companion to make one. */
  async function recallAlone(track) {
    // What the companion made no longer belongs to a track that has changed.
    if (track.sound && !track.fits) {
      forget(track)
      for (const stage of track.stages) setStatus(stage, STATUS.offline)
    }
    if ((track.sound || (await recall(track))) && !companion) for (const stage of track.stages) setStatus(stage, STATUS.stored)
    tellLacking()
  }

  /** Opens the plugin of a stage. If that takes too long, it goes on by itself, and its track is processed again after that. */
  async function openIn(stage) {
    const using = companion
    stage.abort ??= new AbortController()
    const { signal } = stage.abort
    stage.opening ??= using.open(stage.plugin, audio.sampleRate(), signal)
    const { opening } = stage
    let timer
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(Error('it has not answered yet. It may be asking you something in a window of its own'), { late: true })), openMs)
    })
    try {
      const opened = await Promise.race([opening, late])
      stage.opening = undefined
      return opened
    } catch (error) {
      if (!error.late) stage.opening = undefined
      else opening.catch(() => {}).then((opened) => {
        if (!opened && stage.opening === opening) stage.opening = undefined
        if (!opened || stage.closed || using !== companion) return
        stage.refused = false
        const track = [...tracks.values()].find((one) => one.stages.includes(stage))
        if (track) wake(track)
      })
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  /** Opens the plugin of a stage, unless it is open, and gives it the settings of the project. */
  async function prepare(stage) {
    if (stage.closed || stage.crashed) return
    if (!usable(stage) && !stage.refused) {
      if (failures.get(stage.plugin) === 2) return bypass(stage, true)
      if (!installed.has(stage.plugin)) return setStatus(stage, STATUS.missing)
      if (stage.instrument && !companion.notes) {
        stage.refused = true
        setStatus(stage, STATUS.refused)
        return report(`${stage.name} is an instrument, which needs a newer Bloodline Companion.`)
      }
      setStatus(stage, STATUS.working)
      let opened
      const using = companion
      try {
        opened = await openIn(stage)
        const untouched = await using.state(opened.plugin)
        if (using !== companion || stage.closed) return void using.close(opened.plugin).catch(() => {})
        stage.untouched = untouched
        stage.wheeled = new Set()
        Object.assign(stage, { number: opened.plugin, latency: opened.latency, window: opened.window, takesSide: !!opened.side, listening: false, stale: !!app.state(stage.device) })
        if (stage.instrument) {
          stage.names = Array.isArray(opened.outputs) ? opened.outputs.slice(0, 8).map((name, i) => String(name).trim() || `Output ${i + 1}`) : []
          app.outputs?.(stage.device, stage.names)
          if (stage.routes?.length && !stage.names.length && !stage.warned) {
            report(`${stage.name}: this companion provides the first stereo pair only. Update it for separate outputs.`)
            stage.warned = true
          }
        }
        if (companion.sides) app.listens(stage.device, stage.takesSide)
      } catch (error) {
        if (opened) using.close(opened.plugin).catch(() => {})
        if (stage.closed) return
        if (using !== companion || stage.crashed) throw error
        if (error.crashed) return bypass(stage)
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
      stage.followed.clear()
    }
    if (stage.takesSide && companion.sides && !!stage.side !== stage.listening) {
      await companion.listen(stage.number, !stage.listening)
      stage.listening = !stage.listening
    }
    if (stage.side && !stage.listening && !stage.toldSide) {
      stage.toldSide = true
      report(companion.sides ? `${stage.name} has no second input, so it cannot listen to another track.` : `${stage.name} does not hear the track it listens to, which needs a newer Bloodline Companion.`)
    }
    if (stage.clock && !companion.sides && !toldClock) {
      toldClock = true
      report('Plugins only hear the first tempo and time signature of the song. A newer Bloodline Companion tells them the others.')
    }
    if (companion.settings && !stage.moves.every(isWheel)) settle(learn(stage))
    if (leavesOut(stage) && !stage.told) {
      stage.told = true
      report(`${stage.name} plays without its ${stage.moves.every(isWheel) || companion.settings ? 'bends, modulation and pressure' : 'automation'}, which needs a newer Bloodline Companion.`)
    }
    if (windows.delete(stage.device)) {
      if (stage.window) {
        await companion.show(stage.number)
        stage.shown = true
        stage.followed.clear()
        // The app writes only settings that it knows.
        if (companion.hands && !stage.settings) settle(list(stage))
      }
      else report(`${stage.name} has no window of its own.`)
    }
  }

  /** Tells the app what the plugin calls the settings that have lanes, and how it writes their values. */
  async function learn(stage) {
    if (!stage.settings) await list(stage)
    for (const { setting } of stage.moves) await word(stage, setting)
  }

  async function list(stage) {
    // The app shows at most this much of a name.
    stage.settings = (await companion.settingsOf(stage.number)).map((x) => ({ ...x, name: x.name.trim().slice(0, 60) || `Setting ${x.id}` }))
    if (!stage.closed) app.settings(stage.device, stage.settings)
  }

  async function word(stage, setting) {
    stage.worded ??= new Set()
    if (stage.worded.has(setting) || !stage.settings.some(({ id }) => id === setting)) return
    stage.worded.add(setting)
    const texts = await companion.texts(stage.number, setting, TEXTS)
    if (!stage.closed) app.texts(stage.device, setting, texts.map((text) => text.trim().slice(0, 40)))
  }

  /** The engine that plays what goes into a stage. A stage right after another plugin needs none. */
  async function ready(stage, place, frames) {
    if (hears(stage)) await ready(stage.side, 0, frames)
    if (place && !stage.words[9]) return
    stage.engine ??= await newEngine()
    const { engine, words, loaded } = stage
    for (const id of loaded) {
      if (id < FIRST_RENDER || stage.sounds.includes(id)) continue
      engine.x.bl_sample_drop(engine.handle, id)
      loaded.delete(id)
    }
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
    plan(stage)
  }

  /** What an instrument has to do in `frames` from `at` on. The first time after a jump it lets go of what it held before. */
  function presses(stage, at, frames) {
    const list = []
    let { next } = stage
    if (next === undefined) {
      for (const key of stage.held ?? []) list.push({ at: 0, key, velocity: 0 })
      const under = new Map()
      for (next = 0; next < stage.presses.length && stage.presses[next].at < at; next++) under.set(stage.presses[next].key, stage.presses[next])
      for (const { key, velocity, held } of styleBefore(stage.presses, at)) {
        if (!held) list.push({ at: 0, key, velocity }, { at: Math.min(frames - 1, SWITCH_FRAMES), key, velocity: 0 })
        else {
          list.push({ at: 0, key, velocity })
          under.delete(key)
        }
      }
      for (const { key, velocity } of under.values()) if (velocity) list.push({ at: 0, key, velocity })
    }
    for (; next < stage.presses.length && stage.presses[next].at < at + frames; next++) list.push({ ...stage.presses[next], at: stage.presses[next].at - at })
    list.sort((a, b) => a.at - b.at)
    stage.next = next
    stage.held ??= new Set()
    for (const { key, velocity } of list) velocity ? stage.held.add(key) : stage.held.delete(key)
    return list
  }

  /** The audio clips on the track of an instrument, added to its sound as late as that is. */
  function mixDry(stage, sides, wet) {
    return wet.map((data, side) => {
      stage.dry ??= []
      const before = stage.dry[side] ?? new Float32Array(stage.latency)
      const dry = new Float32Array(before.length + data.length)
      dry.set(before)
      dry.set(sides[side], before.length)
      stage.dry[side] = dry.slice(data.length)
      return data.map((x, i) => x + dry[i])
    })
  }

  function plan(stage) {
    const code = stage.engine.plan(stage.words)
    if (code) throw Error(`the engine refused the track (code ${code})`)
    stage.planned = stage.words
  }

  /** Starts at once and with silent effects, which an engine that is already playing does not. */
  function startAt(engine, seconds) {
    halt(engine)
    engine.x.bl_play(engine.handle, seconds)
    return engine.x.bl_latency(engine.handle)
  }

  function halt(engine) {
    // The second stop silences what still rings.
    engine.x.bl_stop(engine.handle)
    engine.x.bl_stop(engine.handle)
    engine.render(BLOCK)
  }

  function play(stage, frames) {
    const { engine } = stage
    // A fader that moves while its track is processed.
    if (stage.planned !== stage.words) {
      plan(stage)
      // Its effects now need another length of time, so nothing after this would be in its place.
      if (engine.x.bl_latency(engine.handle) !== stage.late) again = quit = true
    }
    const sides = [new Float32Array(frames), new Float32Array(frames)]
    for (let at = 0; at < frames; at += BLOCK) {
      engine.render(Math.min(BLOCK, frames - at))
      sides[0].set(engine.left, at)
      sides[1].set(engine.right, at)
    }
    return sides
  }

  /** The next frames of the track that a plugin listens to. They begin where the stretch does, as what goes into the plugin. */
  function listen(side, frames) {
    if (!side.begun && side.late) play(side, side.late)
    side.begun = true
    return play(side, frames)
  }

  async function render(list) {
    const rate = audio.sampleRate()
    for (const track of list) for (const stage of track.stages) if (usable(stage)) setStatus(stage, STATUS.working)
    const fresh = list.some(needsNew)
    const { position, playing } = audio.playhead()
    const follow = !fresh && playing && list.some((track) => Date.now() - track.turned < TURN_MS)
    const pieces = !fresh && list.some(inPieces) && list.every((track) => track.sound.have)
    if (fresh && ![...tracks.values()].some((track) => track.sound?.have)) firstAt = heardAt()
    const long = fresh && list.every((track) => framesOf(track) > (firstAt < track.end ? firstAt + 2 * FIRST_S : 2 * FIRST_S) * rate)
    const from = fresh ? (long && list.every((track) => firstAt < track.end) ? Math.floor(firstAt * rate) : 0) : Math.floor((position + (playing ? AHEAD_S : 0)) * rate)
    const old = new Map(list.map((track) => [track, track.sound]))
    const parts = []
    for (const track of list) {
      const frames = framesOf(track)
      const room = Math.ceil(frames / (ROOM_S * rate)) * ROOM_S * rate
      const device = track.stages.at(-1).device
      const sound = fresh ? { id: ++lastSound, device, rate, channels: [new Float32Array(room), new Float32Array(room)] } : track.sound
      if (fresh && track.routes) {
        sound.routes = track.routes
        sound.outputs = outputsOf(track).map(([target, pair]) =>
          ({ id: ++lastSound, device: target, pair, rate, channels: [new Float32Array(room), new Float32Array(room)] }))
      }
      parts.push({ track, sound, frames, chain: [...track.stages] })
      await blame(track, async () => {
        for (const [place, stage] of track.stages.entries()) await ready(stage, place, frames)
      })
    }
    if (long) return begin(parts, from)
    if (pieces) {
      if (!(await fill(parts))) return
      return finish(parts, old, false)
    }
    // A moved clip leaves the part before both starts alone. Warm up the chain through
    // the same history as the tail of a whole render. Blend only over unchanged frames.
    const first = Math.min(...list.map((track) => track.reuseUntil))
    const reuse = !fresh && !list.some((track) => track.sound.have) && !follow && (!playing || first >= position) && first > TAIL_S && Number.isFinite(first) &&
      parts.every(({ chain }) => chain.every((stage) => !stage.latency && !stage.side && !stage.instrument &&
        !(stage.engine && stage.engine.x.bl_latency(stage.engine.handle))))
    const cut = reuse ? Math.floor(first * rate) - BLEND : 0
    // What comes next first. Then all up to there once more from the start, and on for as long as an earlier sound may ring.
    const settled = cut > 0
      ? await stretch(parts, cut, Infinity, true, false, TAIL_S)
      : await stretch(parts, from, Infinity, !fresh, follow)
    if (settled === undefined) return
    if (!cut && settled && (await stretch(parts, 0, settled + TAIL_S * rate, !fresh)) === undefined) return
    await finish(parts, old, fresh)
  }

  /** Lets long tracks be heard with their first pieces. The rest is processed once all tracks have come this far. */
  async function begin(parts, from) {
    const rate = audio.sampleRate()
    const to = from + FIRST_S * rate
    if ((await stretch(parts, from, to, false)) === undefined) return
    for (const { track, sound, frames } of parts) {
      // A plugin that looks ahead has missed the end of what goes into it.
      const ends = before(track).filter((other) => other.sound.have).map((other) => (gapAfter(other.sound.have, from, frames)?.[0] ?? frames) - rate)
      const old = track.sound
      sound.have = addRange([], from, Math.max(from, Math.min(to, ...ends)))
      // This stays as it is, so that finishing one track does not change the plan of others.
      sound.seconds = frames / rate
      // Until the rest is done, what the track had before is better than silence.
      const kept = [[sound, old], ...(sound.outputs ?? []).map((output) => [output, old?.outputs?.find((one) => one.device === output.device)])]
      for (const [next, last] of kept) {
        next.seconds = sound.seconds
        if (last) for (const [side, data] of next.channels.entries()) {
          const piece = data.slice(from, to)
          data.set(last.channels[side].subarray(0, data.length))
          data.set(piece, from)
        }
      }
      track.sound = sound
      await audio.provide(sound.id)
      if (track.gone) continue
      app.sound(sound.device, sound.id, sound.seconds)
      sound.given = true
      await giveOutputs(track, sound, true, old)
      if (track.gone) continue
      if (old) {
        if (old.device !== sound.device) app.sound(old.device, 0, 0)
        later(() => audio.dropSample(old.id), 1000)
      }
      track.dirty = true
    }
  }

  /** Hands over the separate outputs of a sound. If they are new, those of the sound before are let go. */
  async function giveOutputs(track, sound, fresh, old) {
    for (const output of sound.outputs ?? []) {
      if (fresh) await audio.provide(output.id)
      if (track.gone) return
      app.sound(output.device, output.id, output.seconds)
    }
    if (fresh) for (const output of old?.outputs ?? []) {
      if (!sound.outputs?.some((next) => next.device === output.device)) app.sound(output.device, 0, 0)
      later(() => audio.dropSample(output.id), 1000)
    }
  }

  /** Processes some more of one long track. False once it is through, or if something changed on the way. */
  async function goOn(track) {
    const rate = audio.sampleRate()
    const frames = framesOf(track)
    const gap = gapAfter(track.sound.have, Math.floor(heardAt() * rate), frames)
    if (!gap) return false
    const part = { track, sound: track.sound, frames, chain: [...track.stages] }
    track.dirty = false
    try {
      return (await stretch([part], gap[0], Math.min(gap[1] + TAIL_S * rate, gap[0] + FIRST_S * rate), true)) !== undefined
    } finally {
      track.dirty = true
    }
  }

  /** Processes what is missing of long tracks, first what is heard next. False if something changed on the way. */
  async function fill(parts) {
    const rate = audio.sampleRate()
    for (const { sound, frames } of parts) {
      // The song may have become longer, or an effect may ring on for longer now.
      if (sound.seconds >= frames / rate) continue
      for (const one of [sound, ...(sound.outputs ?? [])]) {
        one.seconds = frames / rate
        app.sound(one.device, one.id, one.seconds)
      }
    }
    try {
      for (;;) {
        const at = Math.floor(heardAt() * rate)
        const gaps = parts.map(({ sound, frames }) => gapAfter(sound.have, at, frames)).filter(Boolean)
        if (!gaps.length) return true
        const ahead = gaps.filter(([, to]) => to > at)
        const next = ahead.length ? ahead : gaps
        const from = Math.min(...next.map(([a]) => a))
        // Earlier sound may ring on into what is there already.
        const end = Math.max(...next.map(([, b]) => b))
        for (const part of parts) Object.assign(part, { done: from, to: part.frames })
        filling = { parts, from, end, since: performance.now() }
        if ((await stretch(parts, from, end + TAIL_S * rate, true)) === undefined) return false
      }
    } finally {
      filling = null
    }
  }

  /** Turns to another place of long tracks if the song goes on there. */
  function steer() {
    if (!filling || again) return
    const rate = audio.sampleRate()
    const at = Math.floor(heardAt() * rate)
    // Shorter tracks are through before the others.
    const under = filling.parts.filter((part) => part.done < part.to)
    if (!under.length) return
    const done = Math.max(filling.from, Math.min(...under.map((part) => part.done)))
    const passed = (performance.now() - filling.since) / 1000
    if (passed * 1000 >= MEASURE_MS) speed = (done - filling.from) / rate / passed
    // From here on it only puts right what rings on, which takes a moment.
    if (done >= filling.end) return
    const gaps = filling.parts.map(({ sound, frames }) => gapAfter(sound.have, at, frames)).filter((gap) => gap && gap[1] > at)
    if (gaps.length && Math.abs(Math.min(...gaps.map(([a]) => a)) - done) > ASTRAY_S * rate) again = true
  }

  /** Whether so much of a track is there from `at` seconds on that playing does not catch up with processing. */
  function enough(track, at) {
    const { have } = track.sound
    if (!have) return true
    const [rate, frames] = [audio.sampleRate(), framesOf(track)]
    const from = Math.floor(at * rate)
    const gap = gapAfter(have, from, frames)
    if (!gap || gap[1] <= from) return true
    return mayStart((gap[0] - from) / rate, (frames - gap[0]) / rate, speed)
  }

  async function finish(parts, old, fresh) {
    const rate = audio.sampleRate()
    for (const { track, sound, frames } of parts) {
      const pieces = !!sound.have
      let end = pieces ? 0 : frames
      while (end && Math.abs(sound.channels[0][end - 1]) <= SILENCE && Math.abs(sound.channels[1][end - 1]) <= SILENCE) end--
      if (pieces) sound.have = undefined
      else sound.seconds = Math.max(track.end, end / rate)
      track.sound = sound
      if (fresh) await audio.provide(sound.id)
      if (track.gone) continue
      app.sound(sound.device, sound.id, sound.seconds)
      sound.given = true
      for (const output of sound.outputs ?? []) {
        if (pieces) continue
        let tail = frames
        while (tail && Math.abs(output.channels[0][tail - 1]) <= SILENCE && Math.abs(output.channels[1][tail - 1]) <= SILENCE) tail--
        output.seconds = Math.max(track.end, tail / rate)
      }
      await giveOutputs(track, sound, fresh, old.get(track))
      if (track.gone) continue
      const before = old.get(track)
      if (fresh && before) {
        if (before.device !== sound.device) app.sound(before.device, 0, 0)
        // The plan that no longer needs it is on its way.
        later(() => audio.dropSample(before.id), 1000)
      }
      for (const stage of track.stages) if (usable(stage)) setStatus(stage, STATUS.ready)
      clearTimeout(track.timer)
      track.timer = later(() => settle(store(track)), STORE_MS)
    }
    tellLacking()
  }

  /** How many frames to go on by now to stay just ahead of the playhead. Undefined once there is no turn to follow. */
  function due(parts, goal, rate) {
    const { position, playing } = audio.playhead()
    const frames = Math.ceil((position + lead) * rate) - goal
    if (!playing || Math.abs(frames) > rate || parts.every(({ track, watched }) => !watched && !(Date.now() - track.turned < TURN_MS))) return
    return frames < LEAST_STEP ? 0 : frames
  }

  /**
   * Processes one stretch of some tracks together, step by step, so that each finds the sound of those before it. With
   * `follow` it stays just ahead of the playhead while the user turns a knob, and starts writing where the playhead is by
   * then. Resolves to the frame from which the sounds have the settings of now, or to nothing if something changed on the
   * way, once some of it is done.
   */
  async function stretch(parts, from, limit, live, follow = false, history = SETTLE_S) {
    const rate = audio.sampleRate()
    const begin = Math.max(0, from - Math.round(history * rate))
    if (follow) lead = Math.max(LEAD_S, lead - LEAD_STEP_S)
    for (const part of parts) {
      const { track, chain } = part
      const to = Math.min(limit, part.frames)
      Object.assign(part, { begin, fed: begin, done: begin, from, to, live, joined: !follow, wrote: false })
      part.taps = (part.sound.outputs ?? []).map((sound) => ({ track, sound, live, main: part.sound }))
      await blame(track, async () => {
        for (const [place, stage] of chain.entries()) {
          if (track.live) return
          // A plugin that is drawing its knob is slow to do this. What still rings is put right at the end.
          if (usable(stage) && !follow) await companion.reset(stage.number)
          if (stage.instrument) {
            stage.presses = pressesOf(stage.words, rate)
            stage.next = stage.dry = undefined
          }
          stage.late = !place || stage.words[9] ? startAt(stage.engine, begin / rate) : 0
          if (hears(stage)) Object.assign(stage.side, { late: startAt(stage.side.engine, begin / rate), begun: false })
        }
      })
      part.late = chain.reduce((sum, stage) => sum + stage.late + (usable(stage) ? stage.latency : 0), 0)
      part.sideLate = Math.max(0, ...chain.map((stage) => (hears(stage) ? stage.side.late : 0)))
    }
    if (parts.some(({ track }) => track.live)) return
    // A plugin that looks ahead needs what goes into it earlier.
    for (const part of [...parts].reverse()) {
      part.ahead = Math.max(0, ...parts.filter((other) => before(other.track).includes(part.track)).map((other) => other.ahead + other.late + other.sideLate))
    }
    const stopped = () => (parts[0].watched ? quit : again)
    let step = FIRST_STEP
    let goal = begin
    let settled = from
    while (parts.some((part) => part.done < part.to)) {
      if (follow) {
        const frames = due(parts, goal, rate)
        if (frames === undefined && parts[0].watched) return
        follow = frames !== undefined
        if (!parts[0].watched) following = follow
        if (frames === 0) {
          await new Promise((resolve) => later(resolve, PAUSE_MS))
          if (stopped()) return
          continue
        }
        step = frames ?? FIRST_STEP
      }
      goal += step
      const running = new Map()
      for (const part of parts) {
        const first = before(part.track).map((track) => running.get(track))
        running.set(part.track, Promise.all(first).then(() => blame(part.track, () => advance(part, goal + part.ahead))))
      }
      await allOf([...running.values()])
      if (parts.some(({ track }) => track.live)) return
      step = Math.min(LAST_STEP, step * 2)
      if (follow) settled = Math.max(...parts.map((part) => part.done))
      if (stopped() && (follow || parts.some((part) => part.wrote))) return
    }
    return settled
  }

  /** Processes one track up to a frame. */
  async function advance(part, goal) {
    const { track, sound, chain, to } = part
    const bpm = chain[0].words[1], beatsPerBar = toldBeats(chain[0].words[2], companion?.shortBars)
    while (part.done < Math.min(goal, to)) {
      let at = part.fed
      const step = Math.min(LAST_STEP, Math.max(LEAST_STEP, goal + part.late - part.fed))
      let sides = play(chain[0], step)
      part.fed += step
      // Effects that look ahead answer late. What they say about the time before the start is dropped.
      const shift = (latency) => {
        const early = Math.min(sides[0].length, Math.max(0, part.begin - (at - latency)))
        sides = sides.map((side) => side.subarray(early))
        at += early - latency
      }
      shift(chain[0].late)
      for (const [place, stage] of chain.entries()) {
        if (!sides[0].length) break
        if (place && stage.words[9]) {
          for (const piece of chunks(sides)) stage.engine.write(FIRST_RENDER, at + piece.at, piece.parts)
          sides = play(stage, sides[0].length)
          shift(stage.late)
          if (!sides[0].length) break
        }
        if (!usable(stage)) continue
        const [first, second] = stage.instrument ? sides.map((side) => new Float32Array(side.length)) : sides
        const notes = stage.instrument ? presses(stage, at, first.length) : []
        const moves = [...movesIn(movesOf(stage), at, first.length, sound.rate), ...(companion.sides ? clockIn(stage.clock, at, first.length, sound.rate) : [])]
        const side = hears(stage) ? listen(stage.side, first.length) : undefined
        const pairs = stage.instrument && sound.outputs?.length ? stage.names.length : 1
        const { left, right, outputs } = await companion.process(stage.number, { left: first, right: second, side, at, bpm, beatsPerBar, notes, moves, pairs })
        steps++
        if (outputs && !track.live && !track.gone && !part.dropped) {
          // Tap each bus at the instrument, before any inserts on its first pair.
          const start = at - stage.latency
          const from = Math.max(part.from, start)
          const until = Math.min(to, start + first.length)
          if (from < until) for (const tap of part.taps) {
            write(tap, from, outputs[tap.sound.pair].map((channel) => channel.slice(from - start, until - start)))
          }
        }
        // Its plugins now belong to the hand.
        if (track.live) return
        sides = stage.instrument ? mixDry(stage, sides, [left, right]) : [left, right]
        shift(stage.latency)
      }
      if (track.gone) return
      if (!sides[0].length) continue
      part.done = at + sides[0].length
      if (part.dropped) continue
      if (!part.joined) {
        const { position, playing } = audio.playhead()
        part.from = Math.max(at, Math.floor((position + (playing ? AHEAD_S : 0)) * sound.rate))
        part.joined = part.from < part.done
      }
      const first = Math.max(at, part.from)
      const end = Math.min(part.done, to)
      if (first < end) write(part, first, sides.map((data) => data.slice(first - at, end - at)))
    }
  }

  /** Puts a piece into the sound of a track, for the ear and for the tracks that it goes into. */
  function write(part, first, sides) {
    // A separate output has the same pieces as the first pair.
    const { sound, live, main = sound } = part
    // A piece that goes on from one that is there needs no blend.
    const blend = live && !part.wrote && !main.have?.some(([a, b]) => a < first && b >= first) && !(main.have && !first)
    for (const [side, data] of sides.entries()) {
      const old = sound.channels[side]
      if (blend) for (let i = 0; i < Math.min(BLEND, data.length); i++) data[i] = old[first + i] + ((data[i] - old[first + i]) * i) / BLEND
      old.set(data, first)
    }
    part.wrote = true
    // After a change, what is still on its way belongs to the time before.
    if (sound.have && !part.watched && !part.track.dirty) sound.have = addRange(sound.have, first, first + sides[0].length)
    if (!live) return
    for (const stage of stages.values()) {
      for (const { loaded, engine } of stage.side ? [stage, stage.side] : [stage]) {
        if (loaded.has(sound.id)) for (const { at, parts } of chunks(sides)) engine.write(sound.id, first + at, parts)
      }
    }
    audio.patch(sound.id, first, sides).then((position) => {
      if ((position + SPARE_S) * sound.rate > first) lead = Math.min(MOST_LEAD_S, lead + LEAD_STEP_S)
    })
  }

  /** Gives a track that is played by hand to a stream. What it was doing starts again after that. */
  function hand(id, track) {
    const [stage] = track.stages
    track.live = true
    track.byHand = id
    if (busy && batch.includes(track)) again = track.dirty = true
    const bpm = stage.words[1], beatsPerBar = toldBeats(stage.words[2], companion.shortBars)
    const held = [...(stage.held ?? [])]
    stage.held = undefined
    const chain = track.stages.filter(usable)
    audio.playStream({ track: id, ...liveInputs(chain), port: companion.stream(chain.map((one) => one.number)), bpm, beatsPerBar, clock: companion.sides ? stage.clock : undefined, held, wheels: companion.wheels ? [...stage.wheeled] : undefined, lanes: lanesByHand(track) })
    track.singing = null
    // The stream has already ended if the engine has failed. The next change after that opens another one.
    if (track.live) sing(track)
  }

  /**
   * While a take adds notes to a track, its instrument also plays those of the song live, as there is no time to process them
   * ahead of playback.
   */
  function sing(track) {
    if (track.lent || !(track.adds || track.singing)) return
    if (!track.live) {
      track.singing = null
      if (!track.adds) return
      mixByHand()
      // This comes back here.
      return reachFor(track.id)
    }
    const [{ words }] = track.stages
    const early = track.stages.filter(usable).reduce((sum, stage) => sum + stage.latency, 0)
    const text = track.adds ? `${track.adds} ${early}` : ''
    if (track.singing?.words === words && track.singing.text === text) return
    track.singing = text ? { words, text } : null
    if (!text) return audio.streamNotes(track.byHand, null)
    const rate = audio.sampleRate()
    const [start, end] = track.adds.map((x) => Math.round(x * rate))
    audio.streamNotes(track.byHand, { presses: pressesOf(words, rate), loop: end > start ? { start, end } : null, early })
  }

  /** Something is played by hand now, so groups, returns and the main track are mixed live. */
  function mixByHand() {
    if (byHand && mixing) return
    byHand = mixing = true
    arrange()
  }

  /** Gives a track to a stream for a hand, if its instrument is in the companion and not in one yet. */
  function reachFor(id) {
    const track = tracks.get(id)
    if (track?.stages[0]?.instrument && !track.live && companion && usable(track.stages[0])) hand(id, track)
  }

  /** The hand has the wheels of the instrument to itself. */
  const lanesByHand = (track) => track.stages.filter(usable).map((stage, place) => (place ? movesOf(stage) : movesOf(stage).filter((move) => !isWheel(move))))

  /** Gives what plays a track live its lanes as they are now. */
  function relane(track) {
    if (!track.live || !companion) return
    if (!track.lent) return audio.streamLanes({ track: track.byHand, lanes: lanesByHand(track) })
    for (const chain of placesOf(track)) audio.streamLanes({ device: chain.at(-1).device, lanes: chain.map(movesOf) })
  }

  /**
   * The runs of plugins on a group, a return or the main track with no device of the engine between them. The last plugin names
   * the place in the engine where the sound leaves.
   */
  function placesOf(track) {
    const places = []
    for (const [place, stage] of track.stages.entries()) {
      if (!place || stage.words[9]) places.push([])
      if (usable(stage)) places.at(-1).push(stage)
    }
    return places.filter((chain) => chain.length)
  }

  /**
   * While a cell or something played by hand sounds, groups, returns and the main track are mixed live, and their plugins are lent
   * to a stream for that. The song is held back for it from the start if it has cells, or else from the first key on.
   */
  function arrange() {
    const wanted = [...tracks.values()].filter((track) => track.bus && !track.gone)
    const open = mixing || live.length > 0
    if (!companion && open && wanted.length && !toldOffline) {
      toldOffline = true
      report('While launcher cells or live notes play, plugins on groups, returns and Main need the Bloodline Companion. You hear the song without them.')
    }
    const able = companion && (hasCells || byHand) ? wanted.filter((track) => track.sound && !needsNew(track) && track.stages.some(usable)) : []
    if (able.length) blocks ||= audio.blocks() + SPARE_BLOCKS
    const list = able.flatMap((track) => placesOf(track).map((chain) => ({
      device: chain.at(-1).device,
      frames: blocks * BLOCK_FRAMES + chain.reduce((sum, stage) => sum + stage.latency, 0),
      numbers: chain.map((stage) => stage.number),
      inputs: chain.map((stage) => stage.input),
    })))
    const text = JSON.stringify(list)
    const changed = text !== reached
    for (const track of tracks.values()) if (track.lent && (changed || halted || !open || !able.includes(track))) takeBack(track)
    if (changed) {
      reached = text
      audio.reach(list.map(({ device, frames }) => ({ device, frames })))
    }
    if (open && !halted) for (const track of able) if (!track.lent) lend(track)
  }

  /** A computer that was too slow may keep up again, so each rest takes back one step of what `late` added. */
  function ease() {
    const rested = atRest
    atRest = !mixing && !live.length && !audio.playhead().playing
    if (!atRest || rested) return
    const less = Math.max(audio.blocks() + SPARE_BLOCKS, blocks - MORE_LEAD)
    if (less >= blocks) return
    blocks = less
    arrange()
  }

  async function lend(track) {
    const lent = (track.lent = { devices: [] })
    track.live = true
    if (watched.includes(track)) quit = true
    if (batch.includes(track)) {
      again = true
      if (busy) track.dirty = true
    }
    try {
      const places = placesOf(track)
      for (const stage of places.flat()) {
        // What was processed ahead of playback has left its lanes and its echoes in there.
        if (stage.moves.length) stage.stale = true
        await prepare(stage)
        await companion.reset(stage.number)
      }
      if (track.lent !== lent) return
      const bpm = track.stages[0].words[1], beatsPerBar = toldBeats(track.stages[0].words[2], companion.shortBars)
      for (const chain of places) {
        const { device } = chain.at(-1)
        lent.devices.push(device)
        audio.openBus({ device, ...liveInputs(chain), lead: blocks, port: companion.stream(chain.map((stage) => stage.number)), bpm, beatsPerBar, clock: companion.sides ? track.stages[0].clock : undefined, moves: chain.map(movesOf) })
      }
    } catch (error) {
      if (track.lent === lent && companion) report(error.message)
    }
  }

  function takeBack(track) {
    for (const device of track.lent.devices) audio.closeBus(device)
    track.lent = null
    track.live = false
    for (const stage of track.stages) if (stage.moves.length) stage.stale = true
    if (track.dirty && !track.gone) wake(track)
  }

  function forget(track) {
    const { sound } = track
    track.sound = null
    if (!sound) return
    for (const output of sound.outputs ?? []) {
      app.sound(output.device, 0, 0)
      later(() => audio.dropSample(output.id), 1000)
    }
    if (sound.portable && !track.gone && !track.fits) report('This track changed. Connect the companion with its plugins to make the sound again.')
    app.sound(sound.device, 0, 0)
    later(() => audio.dropSample(sound.id), 1000)
  }

  function closeStage(stage) {
    stage.closed = true
    if (stage.crashed) fault(stage.device)
    // One that is still opening may never answer.
    stage.abort?.abort()
    clearTimeout(stage.timer)
    for (const { timer } of stage.hands.values()) clearTimeout(timer)
    windows.delete(stage.device)
    if (usable(stage)) companion?.close(stage.number).catch(() => {})
    stages.delete(stage.device)
  }

  async function keep(stage) {
    if (!companion || !usable(stage)) return
    // The knob that a hand is writing belongs to its lane.
    if (stage.written.size) return void (stage.timer = later(() => settle(keep(stage)), KEEP_MS))
    const using = companion
    const { number, stamp } = stage
    const bytes = await using.state(number)
    // The answer may belong to a closed song, a previous process or a change that was undone.
    if (stage.closed || using !== companion || stage.number !== number || stage.stamp !== stamp) return
    if (!bytes.length) return report(`${stage.name} gave no settings. The last ones have been kept.`)
    const text = toBase64(bytes)
    if (text === app.state(stage.device)) return void (stage.edited = false)
    if (!app.keep(stage.device, text)) {
      // The project is busy with a drag, or this is more than it can hold.
      if (text.length > MAX_TEXT) return report(`${stage.name} has more settings than a project can keep.`)
      stage.timer = later(() => settle(keep(stage)), KEEP_MS)
      return
    }
    stage.edited = false
    // The plugin has these settings already.
    stage.stamp = app.list().find((row) => row.device === stage.device)?.stamp
  }

  // Let the plugin accept a choice before committing its undo step. The old render
  // stays in the engine while the companion answers, then is patched from the playhead.
  async function preset(stage, plugin) {
    const using = companion
    const { device, number, name } = stage
    const current = () => !stage.closed && companion === using && number === stage.number
    if (!using || !usable(stage) || !current() || stage.stale || stage.written.size) throw Error(`Wait until ${name} is ready.`)
    if (plugin && plugin.id !== stage.plugin) throw Error(`This sound needs a different version of ${plugin.name}.`)
    if (!plugin || stage.edited) {
      clearTimeout(stage.timer)
      await keep(stage)
      if (stage.edited || !current()) throw Error(`Could not keep the settings of ${name}.`)
      if (!plugin) return
    }
    const before = app.state(device)
    if (before === plugin.state) return
    stage.quietUntil = Date.now() + QUIET_MS
    try {
      await using.setState(number, plugin.state ? fromBase64(plugin.state) : stage.untouched)
      if (!current()) return
      if (app.state(device) !== before || !app.keep(device, plugin.state)) throw Error('The project changed or has no room for these settings.')
    } catch (error) {
      if (!current()) return
      const previous = app.state(device)
      await using.setState(number, previous ? fromBase64(previous) : stage.untouched)
      throw Error(`${name} could not use the sound. ${error.message}`)
    }
    stage.followed.clear()
    stage.stamp = app.list().find((row) => row.device === device)?.stamp
    const track = [...tracks.values()].find((one) => one.stages.includes(stage))
    if (track) {
      track.fits = false
      wake(track)
      wakeCells(track)
    }
  }

  const settle = (promise) => promise.catch((error) => companion && !error.crashed && report(error.message))

  /** Compares the plugins of the project with what is processed. */
  function sync(rows = app.list()) {
    // The song has stopped, so the lanes are written.
    for (const stage of stages.values()) {
      for (const [setting, hand] of [...stage.hands]) if (hand.stays && !app.stays(stage.device, setting)) turn(stage, setting, RELEASE)
    }
    const wanted = new Map()
    for (const row of rows) wanted.set(row.track, [...(wanted.get(row.track) ?? []), row])
    // Another song may use the same number for another plugin.
    const plugins = new Map(rows.map((row) => [row.device, row.plugin]))
    for (const stage of [...stages.values()]) if (plugins.get(stage.device) !== stage.plugin) closeStage(stage)
    for (const [id, track] of tracks) {
      if (wanted.has(id)) continue
      track.gone = true
      if (track.lent) takeBack(track)
      if (batch.includes(track)) again = true
      if (watched.includes(track)) quit = true
      forget(track)
      tracks.delete(id)
    }
    for (const [id, list] of wanted) {
      let track = tracks.get(id)
      if (!track) tracks.set(id, (track = { id, stages: [], sound: null, dirty: false }))
      let changed = list.length !== track.stages.length
      let moved = false
      let first = Infinity
      let other = false
      let laned = false
      let routed = false
      const chain = list.map((row, place) => {
        let stage = stages.get(row.device)
        if (!stage) {
          stage = { device: row.device, plugin: row.plugin, instrument: row.instrument, name: row.name, stamp: row.stamp, moves: row.moves ?? [], loaded: new Set(), room: 0 }
          // The knobs that a hand holds in the window, those of them that it writes, and where lanes have moved others there.
          Object.assign(stage, { hands: new Map(), written: new Map(), followed: new Map() })
          stages.set(row.device, stage)
          // It may have to wait for others.
          setStatus(stage, companion ? STATUS.working : STATUS.offline)
        }
        // A frozen track has the plugin in its sound already, so only its launcher cells need it.
        stage.frozen = row.frozen
        if (stage.instrument) stage.routes = (row.outputs ?? []).map(({ id, pair }) => [id, pair])
        changed ||= track.stages[place] !== stage
        const words = app.input(row.device)
        if (!sameWords(stage.words, words)) {
          first = Math.min(first, firstMovedClip(stage.words, words))
          const samples = planSamples(words)
          // Processing that follows the playhead takes over a moved fader as it goes, but neither other notes nor
          // anything that must be loaded.
          if (stage.planned && !stage.instrument && samples.every((sample) => sample === FIRST_RENDER || stage.loaded.has(sample))) moved = true
          else changed = true
          stage.words = words
          stage.sounds = samples.filter((sample) => sample > FIRST_RENDER)
          stage.clock = clockOf(words, companion?.shortBars)
        }
        if ((stage.input?.track ?? 0) !== row.key || (row.key && stage.input.before !== !!row.before)) {
          routed = true
          stage.input = row.key ? { track: row.key, before: !!row.before } : undefined
        }
        const heard = row.key ? app.keyInput(row.device) : undefined
        if (heard ? !sameWords(stage.side?.words, heard) : stage.side) {
          first = 0
          other = true
          const samples = heard ? planSamples(heard) : []
          if (stage.side?.planned && heard && samples.every((sample) => stage.side.loaded.has(sample))) moved = true
          else changed = true
          stage.side = heard && Object.assign(stage.side ?? { loaded: new Set(), room: 0 }, { words: heard, sounds: samples.filter((sample) => sample > FIRST_RENDER) })
        }
        const moves = row.moves ?? []
        if (JSON.stringify(stage.moves) !== JSON.stringify(moves)) {
          // A setting without its lane goes back to where the project has it.
          if (stage.moves.some((move) => !isWheel(move) && !moves.some((x) => x.setting === move.setting))) stage.stale = true
          stage.moves = moves
          changed = laned = true
        }
        if (stage.stamp !== row.stamp) {
          stage.stamp = row.stamp
          stage.stale = changed = other = true
        }
        return stage
      })
      const routes = chain[0]?.routes?.length ? JSON.stringify(chain[0].routes) : undefined
      if (track.routes !== routes) changed = true
      track.routes = routes
      track.stages = chain
      if (routed && track.live && !track.lent) {
        const { sources = [] } = liveInputs(chain.filter(usable))
        audio.streamLanes({ track: track.byHand, lanes: lanesByHand(track), sources })
      } else if (laned) relane(track)
      track.muted = list[0].muted
      track.level = list[0].level
      track.adds = list[0].adds
      track.bus = list[0].bus
      if (track.end !== list[0].end && !(moved && first > 0)) changed = true
      track.end = list[0].end
      if (changed || moved) track.fits = false
      if (moved && !first) {
        // One change alone is no turn.
        const now = Date.now()
        if (now - track.moved < TURN_MS) track.turned = now
        track.moved = now
      }
      if ((changed || moved) && companion && track.sound?.portable) {
        forget(track)
        // Nothing is left of it to keep.
        changed = true
      }
      if (changed || (moved && (first > 0 || !followed(track)))) wake(track, !changed && Number.isFinite(first) ? first : 0)
      // Opening a project forgets which sounds there are.
      else if (track.sound && !track.dirty && !batch.includes(track) && list.at(-1).sound !== track.sound.id) app.sound(track.sound.device, track.sound.id, track.sound.seconds)
      if (other) wakeCells(track)
    }
    syncCells()
    arrange()
    for (const track of tracks.values()) sing(track)
    tellLacking()
    return rows.length > 0
  }

  return {
    /** Call it again and again while the song plays. Keeps the meters of open plugin windows moving. */
    watch,

    // A copy may include only finished tracks, and only the tracks being sent.
    async portableSounds(ids) {
      const rows = []
      for (const [id, track] of tracks) {
        if ((ids && !ids.has(id)) || track.dirty || track.behind || !track.sound || track.sound.have || track.gone) continue
        if (track.stages.some((stage) => stage.edited || stage.written.size || ![STATUS.ready, STATUS.stored].includes(stage.status))) continue
        const sound = track.sound
        const key = await keyOf(track, true)
        if (key && track.sound === sound && !track.dirty) rows.push({ key, sound })
      }
      return rows
    },

    refreshPortable() {
      for (const track of tracks.values()) if (!track.sound || track.stages.some((stage) => !usable(stage))) {
        if (track.sound) forget(track)
        wake(track)
      }
    },

    /** Call it whenever the project changed. False if it has no plugins. */
    sync: () => sync(),

    /** Keeps the sounds that found no room, and makes those again that went. The second needs the companion. */
    keepAgain() {
      toldLacking = ''
      for (const track of tracks.values()) {
        if (track.loose) settle(store(track))
        else if (track.removed && !track.sound) wake(track)
      }
      tellLacking()
    },

    /** Before saving a copy, collect edits still waiting for the half-second timer. A plugin that hangs keeps its last ones. */
    async flush() {
      let timer
      const all = Promise.all([...stages.values()].filter(stage => stage.edited && !stage.written.size).map(stage => {
        clearTimeout(stage.timer)
        return settle(keep(stage))
      }))
      await Promise.race([all, new Promise((resolve) => (timer = setTimeout(resolve, flushMs)))])
      clearTimeout(timer)
    },

    /** Closes all plugins, because another project has taken the place of this one. Call `sync` for that. */
    leave() {
      for (const cell of cells.values()) {
        clearTimeout(cell.timer)
        if (cell.sound) later(() => audio.dropSample(cell.sound.id), 1000)
      }
      cells.clear()
      prints.clear()
      sync([])
      speed = 0
    },

    /** Takes a paired companion and its plugins, or null once it is gone. */
    use(next, plugins = []) {
      installed = new Set(plugins.map((plugin) => plugin.id))
      const other = next !== companion
      companion = next
      for (const stage of stages.values()) {
        if (other) {
          if (stage.words) stage.clock = clockOf(stage.words, companion?.shortBars)
          stage.number = stage.settings = stage.worded = stage.opening = undefined
          stage.told = stage.toldSide = stage.shown = stage.listening = false
          stage.refused = stage.edited = false
          if (stage.crashed) continue
          if (!companion) setStatus(stage, [...tracks.values()].some((track) => track.sound && track.stages.includes(stage)) ? STATUS.stored : STATUS.offline)
        }
      }
      if (other) for (const stage of [...stages.values()]) letGo(stage)
      if (companion) toldOffline = false
      if (other) toldHands = toldClock = false
      arrange()
      if (companion) for (const track of tracks.values()) if (other || track.stages.some((stage) => !usable(stage))) {
        if (track.sound?.portable && track.stages.every((stage) => installed.has(stage.plugin))) forget(track)
        // A result recalled offline may have been made without a now available plugin.
        if (track.sound?.missing?.some((plugin) => installed.has(plugin))) track.fits = false
        // Made with an older companion. Its name stays the same, so forgetting that lets the new one take its place.
        if (track.sound && heardLongBars(track.stages, track.stages[0].words, track.sound)) Object.assign(track, { fits: false, key: undefined })
        wake(track)
        for (const cell of cells.values()) {
          if (tracks.get(cell.track) !== track) continue
          const old = cell.words && heardLongBars(track.stages, cell.words[0], cell)
          if (old) cell.key = undefined
          if (old || !cell.sound?.ready) cell.dirty = true
        }
      }
    },

    /** Plays a key by hand, by `send`. False if the track has no instrument in the companion. */
    play(id, pitch, velocity, on, send = audio.live) {
      if (on) mixByHand()
      const track = tracks.get(id)
      if (!track?.stages[0]?.instrument) return false
      if (on) reachFor(id)
      if (track.live) send(id, pitch, velocity, on)
      return true
    },

    /** Moves a controller of the instrument on a track by hand, from 0 to 1. False as for `play`. */
    control(id, setting, value) {
      const track = tracks.get(id)
      if (!track?.stages[0]?.instrument) return false
      mixByHand()
      reachFor(id)
      if (track.live) audio.control(id, setting, value)
      return true
    },

    /** A key goes down on a track whose layers are `ids`. The audio thread gives them their notes, so streams have to be there first. */
    join(ids) {
      if (!ids.length) return
      mixByHand()
      for (const id of ids) reachFor(id)
    },

    /** The sound that was played by hand on a track has ended. */
    played(id) {
      const track = tracks.get(id)
      if (!track?.live) return
      track.live = false
      track.singing = null
      if (track.dirty) wake(track)
    },

    /** Handles an event of the companion. */
    onEvent({ event, plugin, latency, setting, value }) {
      const stage = [...stages.values()].find((one) => usable(one) && one.number === plugin)
      if (!stage) return
      const track = [...tracks.values()].find((one) => one.stages.includes(stage))
      const quiet = Date.now() <= (stage.quietUntil ?? 0)
      if (event === 'gone' || event === 'hidden') {
        stage.shown = false
        if (watched.includes(track)) quit = true
      }
      if (event === 'hidden') letGo(stage)
      if (event === 'release') return void turn(stage, setting, RELEASE)
      if (event === 'touch') return void (quiet || turn(stage, setting, TOUCH, value))
      // Some plugins say again what a lane has just shown in their window.
      if (event === 'edit' && !stage.hands.has(setting) && Math.abs(stage.followed.get(setting) - value) < LEAST_MOVE) return
      if (event === 'gone') return bypass(stage)
      if (event === 'changed') stage.latency = latency
      else if (event !== 'edit') return
      if (setting !== undefined && !quiet) app.moved(stage.device, setting)
      if (event === 'edit' && !quiet && !companion.hands && app.writes()) tellHands()
      if (event === 'edit' && !quiet && value !== undefined && turn(stage, setting, MOVE, value)) return
      if (track) {
        track.fits = false
        if (event === 'edit') track.turned = Date.now()
        // Processing that follows the playhead picks an edit up by itself.
        if (event !== 'edit' || !followed(track)) wake(track)
        wakeCells(track)
      }
      if (event === 'edit' && !quiet) edited(stage)
    },

    /** Keep the current settings while the user names them, or try a saved sound in order. */
    preset(device, plugin) {
      const stage = stages.get(device)
      if (!stage) return Promise.reject(Error('Open the plugin before choosing a sound.'))
      const next = (stage.preset ?? Promise.resolve()).then(() => preset(stage, plugin))
      stage.preset = next.catch(() => {})
      return next
    },

    /** Shows the window of a plugin, as soon as it is open. Starts a crashed one again. */
    show(device) {
      windows.add(device)
      const stage = stages.get(device)
      if (!stage) return
      if (stage.crashed) {
        // Keep the first strike so that a failed manual retry still counts as two.
        countFailure(stage.plugin, 1)
        fault(stage.device)
        stage.crashed = false
      }
      stage.refused = false
      if (!companion) return
      const track = [...tracks.values()].find((one) => one.stages.includes(stage))
      if (usable(stage)) settle(prepare(stage))
      else if (track) {
        wake(track)
        wakeCells(track)
      }
    },

    /** Takes the ids of the launcher cells that play or come next. They are prepared before the others. */
    playCells(ids, next = []) {
      const added = [...ids.filter((id) => !live.includes(id) || queued.includes(id)), ...next.filter((id) => !queued.includes(id))]
      queued = next
      live = ids.concat(next)
      ease()
      if (!added.length) return
      for (const cell of cells.values()) {
        if (!cell.left || !added.includes(cell.id)) continue
        cell.left = false
        start()
      }
      arrange()
    },

    /** Says whether the engine mixes groups, returns and the main track live now. Without an answer there is no engine, and its streams went with it. */
    mix(on) {
      if (on === undefined) {
        live = queued = []
        mixing = false
        for (const track of tracks.values()) if (track.lent) takeBack(track)
        return
      }
      if (on === mixing) return
      mixing = on
      byHand ||= on
      arrange()
    },

    /** Says whether the song has launcher cells, so that it is held back for the plugins before one starts. */
    launcher(on) {
      hasCells = on
      arrange()
    },

    /** The answers for the place of a device came too late, for the `times`th time since it was lent. */
    late(device, times) {
      const stage = stages.get(device)
      if (!stage) return
      if (!stage.toldLate) report(`${stage.name} answers too late, so it is left out for a moment.`)
      stage.toldLate = true
      if (times % LATE_TIMES || blocks >= MOST_BLOCKS) return
      blocks += MORE_LEAD
      arrange()
    },

    /** Lists the settings of a plugin for the app. */
    list(device) {
      const stage = stages.get(device)
      if (!stage || !companion || !usable(stage)) return
      if (companion.settings) settle(list(stage))
      else report('Automating a plugin needs a newer Bloodline Companion.')
    },

    /** Tells the app how a plugin writes the values of a setting, by its place in the list. */
    word(device, place) {
      const stage = stages.get(device)
      const setting = stage?.settings?.[place]
      if (setting && companion?.settings && usable(stage)) settle(word(stage, setting.id))
    },

    /** Whether the song uses any plugins. */
    used: () => tracks.size > 0,

    /**
     * The plugins of tracks that have no sound with them yet, or of long ones not enough of it for a song that starts at `at`
     * seconds, as `{ key, name, steps }`, `steps` being a text that changes while they get on. Without a companion there are none, and those that cannot be used or have crashed do not count.
     */
    loading(at = 0) {
      startsAt = at
      if (!companion) return []
      steer()
      const waiting = [...tracks.values()].filter((track) => (track.dirty || batch.includes(track)) && track.end && !blocked(track) && !(track.sound?.given && track.sound.device === track.stages.at(-1).device && enough(track, at)))
      const stages = waiting.flatMap((track) => track.stages).filter((stage) => !stage.frozen && stage.status !== STATUS.missing && stage.status !== STATUS.refused)
      return stages.map((stage) => ({ key: `plugin ${stage.device}`, name: stage.name, steps: `${steps} ${stage.status} ${usable(stage)}` }))
    },

    /** The processed sound of a track or a launcher cell by its id, as a sample. */
    sample: (id) => [...tracks.values(), ...cells.values()].find((one) => one.sound?.id === id)?.sound ??
      [...tracks.values()].flatMap((one) => one.sound?.outputs ?? []).find((pair) => pair.id === id),

    /**
     * The processed sound of all tracks as it is now, for an export: `sample(id)` as above. Until `done()`, a track that changes gets
     * a new sound instead of a change in this one.
     */
    borrow() {
      const sounds = [...tracks.values()].flatMap((one) => (one.sound ? [one.sound] : []))
      for (const sound of sounds) sound.borrowed = (sound.borrowed ?? 0) + 1
      return {
        sample: (id) => sounds.flatMap((sound) => [sound, ...(sound.outputs ?? [])]).find((one) => one.id === id),
        done() { for (const sound of sounds.splice(0)) sound.borrowed-- },
      }
    },

    /** Resolves once nothing is being processed. */
    async settled() {
      halted = [...tracks.values()].some((track) => track.lent && track.dirty)
      if (halted) arrange()
      rushing = true
      catchUp()
      while (busy) await busy
      rushing = false
      if (halted) {
        halted = false
        arrange()
      }
    },

    /** The names of plugins in use that tracks play without. */
    unheard: () => [...stages.values()].filter((stage) => !stage.frozen && stage.status !== STATUS.ready && stage.status !== STATUS.stored).map((stage) => stage.name),
  }
}
