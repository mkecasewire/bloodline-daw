// Connects web/controllers.js to app.wasm and web/settings.js. No project state lives here.
import { connectControllers, findSurfacePairs } from './controllers.js'
import { bankStep } from './surface.js'
import { GAMEPAD, GAMEPAD_BUTTONS, GAMEPAD_NAME } from './gamepad.js'
import { createFollowKnobs, KNOBS, parseKnobs } from './follow-knobs.js'

const SETTINGS_KEY = 'controllers'
const IDLE_MS = 400
// In place of the id of a port that came by its name from another computer, until a port of that name is here.
const BY_NAME = 'name:'
const waits = ({ input }) => input.startsWith(BY_NAME)
const numbersOf = ({ number, mode }) => (mode === 'absolute14' ? [number, number + 32] : [number])
/** Whether two assignments or following knobs are of the same control. */
const sameControl = (a, b) => a.input === b.input && a.channel === b.channel && (a.type ?? 'cc') === (b.type ?? 'cc')
  && numbersOf(a).some((number) => numbersOf(b).includes(number))
// What is learned while the knobs are turned one after the other.
const LEARN_KNOBS = 'knobs'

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
  pad: 4,
  // Knobs that follow the open panel; see app/follow_knobs.blood.
  turn: 5,
  endTurn: 6,
  waits: 7,
  page: 8,
}

const KIND = {
  masterGain: 0,
  trackGain: 1,
  trackPan: 2,
  // The first macro of a track; the other seven follow.
  macro: 3,
  crossfader: 32,
  // With the id of the linked fader in place of a track's.
  link: 33,
  send: 34, // First return, in mixer order.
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

/** The kinds of a press on the clip launcher; see `app_control_gesture`. */
const PADS = { cell: 0, row: 1, stop: 2, stopAll: 3, backAll: 4, capture: 5, up: 6, down: 7, left: 8, right: 9, repeat: 11, slower: 12, faster: 13, throw: 15, position: 18 }
/** The two buttons that go to other settings for the knobs. */
const PAGES = { knobsBack: 0, knobsOn: 1 }
const PAD_NAMES = {
  knobsBack: 'Knobs: previous settings', knobsOn: 'Knobs: next settings',
  stopAll: 'Stop grid', backAll: 'All back', capture: 'Capture', up: 'Pads up', down: 'Pads down', left: 'Pads left', right: 'Pads right',
  play: 'Play', halt: 'Stop', record: 'Record', loop: 'Loop', repeat: 'Repeat', slower: 'Repeat slower', faster: 'Repeat faster', throw: 'Throw',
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
    capture: false,
    // The places that pads launch, as rows of digits: 0 empty, 1 filled, 2 waiting, 3 playing, 4 recording.
    grid: [],
    // What each of the following knobs moves now.
    knobs: [],
    colours: [],
    tracks: [],
    returns: [],
    macros: new Map(),
    // The names of the positions of macros, by their pads.
    positions: new Map(),
    // From 0 for side A to 1 for side B, or null while no track is on either.
    crossfader: null,
    links: new Map(),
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
    } else if (cols[0] === 'G' && cols.length >= 3) {
      snap.capture = cols[1] === '1'
      snap.grid = cols[2].split(',')
    } else if (cols[0] === 'C' && cols.length === 2) {
      snap.colours = cols[1].split(',')
    } else if (cols[0] === 'T' && cols.length >= 10) {
      const track = {
        id: Number(cols[1]),
        sends: new Map(),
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
    } else if (cols[0] === 'H') {
      const track = snap.byId.get(Number(cols[1]))
      if (track) track.hidden = true
    } else if (cols[0] === 'R') {
      snap.returns.push(Number(cols[1]))
    } else if (cols[0] === 'S') {
      snap.byId.get(Number(cols[1]))?.sends.set(Number(cols[2]), Number(cols[3]))
    } else if (cols[0] === 'X' && cols.length >= 2) {
      snap.crossfader = Number(cols[1])
    } else if (cols[0] === 'L' && cols.length >= 4) {
      snap.links.set(`link.id.${cols[1]}`, { trackId: Number(cols[1]), value: Number(cols[2]), name: cols.slice(3).join('\t') })
    } else if (cols[0] === 'F' && cols.length >= 4) {
      snap.knobs.push({ id: cols[1], value: Number(cols[2]), choices: Number(cols[3]) })
    } else if (cols[0] === 'P' && cols.length >= 4) {
      snap.positions.set(`pad.position.${cols[1]}.${cols[2]}`, cols.slice(3).join('\t'))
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
  const names = Object.fromEntries(Object.entries(raw?.names ?? {}).filter(([, name]) => typeof name === 'string'))
  return { assignments, surfaces, knobs: parseKnobs(raw?.knobs), names }
}

function sendTarget(snap, key) {
  const match = /^track\.(\d+)\.send\.(\d+)\.gain$/.exec(key)
  if (!match) return null
  const track = snap.tracks[Number(match[1])]
  const slot = Number(match[2])
  const to = snap.returns[slot]
  return track && to && track.id !== to ? { track, to, slot } : null
}

function resolveTarget(snap, key) {
  const send = sendTarget(snap, key)
  if (send) return { kind: KIND.send + send.slot, trackId: send.track.id }
  if (key === 'master.gain') return { kind: KIND.masterGain, trackId: 0 }
  if (key === 'crossfader') return snap.crossfader === null ? null : { kind: KIND.crossfader, trackId: 0 }
  if (snap.links.has(key)) return { kind: KIND.link, trackId: snap.links.get(key).trackId }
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

/** The parts of `pad.cell.0.1`, or null for another parameter. A position has the id of its track and its number there. */
function padOf(key) {
  const [head, name, row, col] = key.split('.')
  return head === 'pad' ? { name, row: Number(row ?? 0), col: Number(col ?? 0) } : null
}

/** The lamp of a pad, from 0 to 4. */
function lampOf(snap, { name, row, col }) {
  const states = (list) => Math.max(0, ...list.map(Number))
  switch (name) {
    case 'cell': return Number(snap.grid[row]?.[col] ?? 0)
    case 'row': return states([...(snap.grid[row] ?? '')])
    case 'stop': return snap.grid.some((line) => line.length > row) ? 1 : 0
    case 'capture': return snap.capture ? 3 : 1
    case 'play': return snap.playing ? 3 : 1
    case 'record': return snap.record ? 4 : 1
    case 'loop': return snap.loop ? 3 : 1
    default: return 1
  }
}

function formatPad({ name, row, col }) {
  if (name === 'cell') return `Cell in row ${row + 1}, track ${col + 1}`
  if (name === 'row') return `Row ${row + 1}`
  if (name === 'stop') return `Stop of track ${row + 1}`
  return PAD_NAMES[name] ?? name
}

function formatTarget(snap, parameter) {
  const pad = padOf(parameter)
  if (pad?.name === 'position') {
    const track = pad.row === 0 ? 'Main' : snap.byId.get(pad.row)?.name ?? 'Deleted track'
    return `${track} ${snap.positions.get(parameter) ?? 'deleted position'}`
  }
  if (pad) return formatPad(pad)
  if (parameter === 'master.gain') return 'Main volume'
  if (parameter === 'crossfader') return 'Crossfader'
  if (parameter.startsWith('link.id.')) return snap.links.get(parameter)?.name ?? 'Deleted linked fader'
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
  // app/gamepad.blood looks for these words. The numbers are those of web/gamepad.js.
  if (a.input === GAMEPAD) {
    const stick = (left) => `game controller ${left ? 'left' : 'right'} stick`
    if (a.type === 'cc') return `${stick(a.number < 2)} ${a.number % 2 ? 'up and down' : 'sideways'}`
    if (a.number >= GAMEPAD_BUTTONS) return `${stick(a.number < GAMEPAD_BUTTONS + 4)} ${['left', 'right', 'up', 'down'][(a.number - GAMEPAD_BUTTONS) % 4]}`
    return `game controller button ${a.number + 1}`
  }
  const kind = a.type === 'note' ? 'Note' : 'CC'
  const ch = Number.isInteger(a.channel) ? a.channel + 1 : 1
  return `${kind} ${a.number}, ch ${ch}`
}

/**
 * Manages Web MIDI controllers and Mackie Control desks for the app.
 * Only resume saved controls if MIDI permission has already been granted.
 */
export function createControls({
  settings,
  readSnapshot,
  gesture,
  report = () => {},
  activity,
  navigator = globalThis.navigator,
  clock = realtime,
} = {}) {
  let saved = parseSaved(settings?.get?.(SETTINGS_KEY))
  let removal = null
  const pending = new Map()
  // Coalesce bursts per physical input. Resolve the row when reporting, since ports can move.
  function observe(port, data) {
    if (!activity || data.length < 2 || data[0] < 128 || data[0] >= 240) return
    const type = data[0] >> 4
    const label = type === 11 ? `Knob ${data[1]}: ${data[2]}`
      : type === 8 || (type === 9 && !data[2]) ? `Released note ${data[1]}`
        : type === 9 ? `Note ${data[1]}: ${data[2]}`
          : type === 14 ? `Pitch bend ${(data[2] << 7) + data[1] - 8192}`
            : type === 12 ? `Program ${data[1]}` : `Pressure ${data.at(-1)}`
    const item = pending.get(port) ?? {}
    item.label = label
    const send = (text) => {
      if (!connected || access?.inputs.get(port.id) !== port) return
      const row = inputs.findIndex((input) => input.id === port.id)
      if (row >= 0) activity(row, text)
    }
    if (item.flush == null) item.flush = clock.setTimeout(() => {
      item.flush = null
      send(item.label)
    }, 40)
    if (item.end != null) clock.clearTimeout(item.end)
    item.end = clock.setTimeout(() => { send(''); pending.delete(port) }, 450)
    pending.set(port, item)
  }
  function stopActivity() {
    for (const item of pending.values()) {
      if (item.flush != null) clock.clearTimeout(item.flush)
      clock.clearTimeout(item.end)
    }
    pending.clear()
  }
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

  /** What is saved, with `inputOf` and `outputOf` in place of the ids of ports. */
  function renamed(inputOf, outputOf) {
    const named = (item) => ({ ...item, input: inputOf(item.input) })
    // Two desks of the same model can have identical names in an imported settings file.
    const usedIns = new Set(saved.surfaces.map(s => s.input))
    const usedOuts = new Set(saved.surfaces.map(s => s.output))
    return {
      assignments: saved.assignments.map(named),
      surfaces: saved.surfaces.map((pair) => ({ input: inputOf(pair.input, usedIns), output: outputOf(pair.output, usedOuts) })),
      knobs: { ...saved.knobs, list: saved.knobs.list.map(named) },
    }
  }

  function save() {
    // The names of the ports go with it: only they mean something on another computer.
    const names = {}
    const keep = (ports) => (id) => {
      const name = ports?.get(id)?.name || saved.names[id]
      if (name) names[id] = name
      return id
    }
    renamed(keep(access?.inputs), keep(access?.outputs))
    saved = { ...saved, names }
    settings?.set?.(SETTINGS_KEY, { assignments: saved.assignments, surfaces: saved.surfaces, knobs: saved.knobs, names })
  }

  /** Finds ports that are only known by name. True if there was one. What was assigned here since stays as it is. */
  function findPorts() {
    let found = false
    const byName = (ports) => (id, used) => {
      if (!id.startsWith(BY_NAME)) return id
      const port = [...ports.values()].find((one) => one.state !== 'disconnected' && one.name === id.slice(BY_NAME.length) && !used?.has(one.id))
      if (port) used?.add(port.id)
      found ||= !!port
      return port?.id ?? id
    }
    const next = access && renamed(byName(access.inputs), byName(access.outputs))
    if (!found) return false
    const here = [...saved.assignments, ...saved.knobs.list].filter((item) => !waits(item))
    const free = (list, before) => list.filter((item, i) => !waits(before[i]) || !here.some((one) => sameControl(one, item)))
    saved = {
      ...saved, ...next,
      assignments: free(next.assignments, saved.assignments),
      knobs: { ...next.knobs, list: free(next.knobs.list, saved.knobs.list) },
    }
    knobs.use(saved.knobs.list)
    save()
    return true
  }

  // Turning one or more of the following knobs is one step, until they rest or move something else.
  let turning = null

  function endTurn() {
    if (!turning) return
    clock.clearTimeout(turning.timer)
    turning = null
    gesture(OP.endTurn, 0, 0, 0)
  }

  const follow = {
    here: () => saved.knobs.here,
    read(place) {
      refreshSnapshot()
      return snap.knobs[place]
    },
    turn(place, value) {
      flushCoalescing()
      const over = snap.knobs.map(({ id }) => id).join()
      if (turning && turning.over !== over) endTurn()
      if (turning) clock.clearTimeout(turning.timer)
      gesture(OP.turn, place, 0, value)
      turning = { over, timer: clock.setTimeout(endTurn, IDLE_MS) }
    },
    waits: (place, value) => gesture(OP.waits, place, 0, value),
  }
  // The right stick of a game controller turns the first two of them, like endless knobs.
  const sticks = createFollowKnobs({ ...follow, list: [0, 1].map((number) => ({ input: GAMEPAD, channel: 0, number, mode: 'twos-complement' })), changed() {} })
  const knobs = createFollowKnobs({
    ...follow,
    list: saved.knobs.list,
    changed() {
      if (knobs.learning() === null) {
        keepKnobs({ list: knobs.list() })
        if (learningKey === LEARN_KNOBS) learningKey = null
      }
      settled()
    },
  })

  function keepKnobs(change) {
    saved = { ...saved, knobs: { ...saved.knobs, ...change } }
    save()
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

  function pairIndices(pair) {
    if (!pair) return [0, 0]
    const inIx = inputs.findIndex((p) => p.id === pair.input)
    const outIx = outputs.findIndex((p) => p.id === pair.output)
    return [inIx >= 0 ? inIx + 1 : 0, outIx >= 0 ? outIx + 1 : 0]
  }

  /** The assignments as the page lists them: the cells of one box are one entry. */
  function listed() {
    const lists = new Map()
    saved.assignments.forEach((a, i) => {
      const key = a.parameter.startsWith('pad.cell.') && a.input !== GAMEPAD ? `${a.input} cells` : i
      lists.set(key, [...(lists.get(key) ?? []), a])
    })
    return [...lists.values()]
  }

  function emitState() {
    refreshSnapshot()
    readPorts()
    const suggestion = findSurfacePairs(
      inputs.filter(p => !saved.surfaces.some(s => s.input === p.id)),
      outputs.filter(p => !saved.surfaces.some(s => s.output === p.id)),
    )[0]
    const lines = []
    if (error) lines.push(`E${error}`)
    if (learningKey) {
      if (learningKey === 'pad.fill' || learningKey === 'pad.teach') {
        const waits = connected?.learning() ?? { corners: 0 }
        const teach = learningKey === 'pad.teach'
        if (waits.failed) lines.push(teach ? 'EThese corners do not make a regular grid. Start again at the bottom left.' : 'EThese two pads do not match a known box. Try Teach a box or assign pads one by one.')
        const corners = teach ? ['bottom left', 'bottom right', 'top right', 'top left'].map(place => 'the pad at the ' + place)
          : ['the lowest pad on the left', 'the highest pad on the right']
        lines.push('L' + corners[waits.corners])
      } else if (learningKey === LEARN_KNOBS) lines.push(`Lknob ${(knobs.learning() ?? 0) + 1} of ${KNOBS}`)
      else lines.push('L' + formatTarget(snap, learningKey))
    }
    if (saved.assignments.some(a => a.parameter.startsWith('pad.cell.') && inputs.some(i => i.id === a.input))) lines.push('D')
    for (const port of inputs) lines.push(`I${port.name}`)
    for (const port of outputs) lines.push(`O${port.name}`)
    for (const pair of saved.surfaces.length ? saved.surfaces : [null]) lines.push('P' + pairIndices(pair).join(' '))
    lines.push(`B${saved.surfaces.length}`)
    if (suggestion) lines.push('N' + pairIndices(suggestion).join(' '))
    lines.push(`F${saved.knobs.list.length} ${saved.knobs.here ? 1 : 0} ${saved.knobs.macros ? 1 : 0}`)
    if (removal && removal.after === saved.assignments) lines.push('U')
    for (const list of listed()) {
      const [a] = list
      const duplicate = list.some(item => saved.assignments.some(b => !list.includes(b) && sameControl(item, b)) || saved.knobs.list.some(b => sameControl(item, b)))
      if (duplicate) lines.push('X')
      const name = waits(a) ? a.input.slice(BY_NAME.length) : access?.inputs.get(a.input)?.name ?? 'a box'
      const later = waits(a) ? ', once it is connected' : ''
      lines.push(list.length > 1 ? `A${list.length} pads of ${name} for cells${later}` : `A${formatTarget(snap, a.parameter)} (${formatBinding(a)}${later && ` of ${name}${later}`})`)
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

  /** Tells the page how it is. A box that was plugged in while something was learned gets what was kept for it now. */
  function settled() {
    if (connected && !learningKey && findPorts()) return void reconnect()
    emitState()
  }

  function persistLearnedIfDone() {
    if (!connected) return
    const next = connected.assignments()
    const changed = JSON.stringify(next) !== JSON.stringify(saved.assignments)
    if (changed) {
      saved = { ...saved, assignments: next }
      save()
    }
    if (learningKey?.startsWith('pad.') ? !connected.learning() : changed) {
      learningKey = null
      settled()
    } else if (learningKey === 'pad.fill' || learningKey === 'pad.teach') emitState()
  }

  const program = {
    // One snapshot per grid, not one round trip through wasm for each individual lamp.
    refreshPads: refreshSnapshot,
    refreshSurface: refreshSnapshot,
    colour(key) {
      const pad = padOf(key)
      if (pad?.name === 'cell') return parseInt(snap.colours[pad.row]?.[pad.col], 16)
    },
    get(key) {
      const pad = padOf(key)
      if (pad) return lampOf(snap, pad)
      refreshSnapshot()
      return program.peek(key)
    },
    // Called for every lamp and fader, from a single snapshot shared by both desks.
    peek(key) {
      if (key === 'tracks') return snap.tracks.length
      if (key === 'sends') return snap.returns.length
      const send = sendTarget(snap, key)
      if (send) return send.track.sends.get(send.to) ?? 0
      if (key === 'master.gain') return snap.masterGain
      if (key === 'play') return snap.playing
      if (key === 'stop') return !snap.playing
      if (key === 'loop') return snap.loop
      if (key === 'record') return snap.record
      if (key === 'crossfader') return snap.crossfader ?? undefined
      if (snap.links.has(key)) return snap.links.get(key).value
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
    begin(key, touched = false) {
      refreshSnapshot()
      const target = resolveTarget(snap, key)
      if (!target) {
        active.set(key, null)
        return
      }
      if (!touched && coalescing && coalescing.key === key && coalescing.target.trackId === target.trackId) {
        clearCoalescingTimer()
        active.set(key, { target, coalesced: true })
        return
      }
      flushCoalescing()
      endTurn()
      if (gesture(OP.begin, target.kind, target.trackId, touched ? 1 : 0) === false) return
      active.set(key, { target, coalesced: false })
    },
    set(key, value) {
      const entry = active.get(key)
      if (!entry) return
      gesture(OP.set, entry.target.kind, entry.target.trackId, value)
      if (learningKey) persistLearnedIfDone()
    },
    commit(key, single = false) {
      const entry = active.get(key)
      active.delete(key)
      if (!entry) return
      // A single turn of a knob stays open briefly so a sweep is one undo step.
      if (single) {
        coalescing = { key, target: entry.target, timer: null }
        scheduleCoalescing()
        return
      }
      if (entry.coalesced) coalescing = null
      gesture(OP.commit, entry.target.kind, entry.target.trackId, 0)
    },
    release(key) {
      const pad = padOf(key)
      if (pad?.name === 'cell') gesture(OP.pad, 10, pad.row, pad.col)
      if (pad?.name === 'throw') gesture(OP.pad, 16, 0, 0)
    },
    press(key, value = 0) {
      const pad = padOf(key)
      endTurn()
      if (pad) {
        // Straight to the engine: the lamps and the page come after.
        const { name, row, col } = pad
        if (name in PADS) gesture(OP.pad, PADS[name], row, col)
        else if (name in PAGES) gesture(OP.page, PAGES[name], 0, 0)
        else gesture(OP.press, PRESS[name === 'halt' ? 'stop' : name], 0, 0)
        sync()
        return
      }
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
                  if (connected && !learningKey && findPorts()) return void reconnect()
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
        // A stick moves a value while it is pushed, like an endless knob.
        if (port.id === GAMEPAD && learningKey && event.data[0] >> 4 === 11) connected?.learn(learningKey, 'twos-complement')
        original(event)
        observe(port, event.data)
        if (learningKey) persistLearnedIfDone()
      }
      wrapped._bloodlineWrapped = true
      port.onmidimessage = wrapped
    }
  }

  async function reconnect() {
    flushCoalescing()
    endTurn()
    if (connected) {
      connected.close()
      connected = null
    }
    const pairs = saved.surfaces
      .map((desk, i) => ({ ...desk, offset: 8 * i, step: bankStep(saved.surfaces.length) }))
      .filter(s => s.input && s.output && !waits(s) && !s.output.startsWith(BY_NAME))
    try {
      connected = await connectControllers(program, {
        navigator: wrapNavigator(),
        surfaces: pairs,
        assignments: saved.assignments,
        knobs,
        clock,
      })
      if (findPorts()) return reconnect()
      if ([...saved.assignments, ...saved.surfaces, ...saved.knobs.list].some(({ input }) => access.inputs.get(input) && !saved.names[input])) save()
      wrapInputReceive()
      error = ''
      if (learningKey && learningKey !== LEARN_KNOBS) connected.learn(learningKey)
      emitState()
      return true
    } catch (err) {
      connected = null
      access = null
      learningKey = null
      knobs.cancel()
      error = err?.message || 'Could not access MIDI devices. Check MIDI permission for Bloodline.'
      emitState()
      return false
    }
  }

  function sync() {
    // Runs with every report from the audio, so it costs nothing without a controller.
    if (connected && refreshSnapshot()) notify()
  }

  function replace(next) {
    flushCoalescing()
    endTurn()
    learningKey = null
    saved = next
    knobs.use(saved.knobs.list)
    save()
    if (connected) return reconnect()
    emitState()
  }

  return {
    async resume(permissions = navigator?.permissions) {
      const pads = saved.assignments.some(a => a.parameter.startsWith('pad.'))
      if (connected || learningKey || (!pads && !saved.knobs.list.length && !saved.surfaces.length)) return true
      const permission = await permissions?.query({ name: 'midi', sysex: saved.surfaces.length > 0 }).catch(() => null)
      if (connected || learningKey) return true
      // Knobs alone wait without a word.
      return (permission?.state === 'granted' && await reconnect()) || !pads
    },
    dark() {
      connected?.dark()
      lastSnapshotText = ''
    },
    connect: reconnect,
    /** A game controller is read now: its learned buttons work again, and the page gets to know them. */
    useGamepad() {
      if (!connected && !learningKey && saved.assignments.some((a) => a.input === GAMEPAD)) return reconnect()
      emitState()
      return null
    },
    /** Takes a turn of the right stick of a game controller. */
    stick: (bytes) => sticks.receive(GAMEPAD, bytes),
    /** Waits for the knobs to be turned, one after the other. */
    async learnKnobs() {
      learningKey = LEARN_KNOBS
      connected?.learn(null)
      knobs.learn()
      if (!connected) return reconnect()
      wrapInputReceive()
      emitState()
      return true
    },
    /** Goes on with the knobs that were turned so far. */
    endKnobs() {
      if (learningKey !== LEARN_KNOBS) return
      learningKey = null
      knobs.finish()
      keepKnobs({ list: knobs.list() })
      settled()
    },
    forgetKnobs() {
      endTurn()
      if (learningKey === LEARN_KNOBS) learningKey = null
      knobs.forget()
      keepKnobs({ list: [] })
      emitState()
    },
    /** Whether a knob moves a value from `here`, where it is, and whether the `macros` of the track come first. */
    chooseKnobs(choice) {
      keepKnobs(choice)
      emitState()
    },
    disconnect() {
      stopActivity()
      flushCoalescing()
      endTurn()
      learningKey = null
      knobs.cancel()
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
      knobs.cancel()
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
      knobs.cancel()
      connected?.learn(null)
      settled()
    },
    undoRemove() {
      if (!removal || removal.after !== saved.assignments) return
      saved = { ...saved, assignments: removal.before }
      removal = null
      save()
      if (connected) return reconnect()
      emitState()
    },
    remove(index) {
      const gone = listed()[index]
      if (!gone) return
      const after = saved.assignments.filter((a) => !gone.includes(a))
      removal = { before: saved.assignments, after }
      saved = { ...saved, assignments: after }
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
      if (saved.surfaces.length >= 2 || saved.surfaces.some(s => s.input === input.id || s.output === output.id)) {
        error = 'Each surface needs its own MIDI input and output.'
        emitState()
        return
      }
      saved = { ...saved, surfaces: [...saved.surfaces, { input: input.id, output: output.id }] }
      save()
      error = ''
      if (connected) return reconnect()
      emitState()
    },
    sync,
    /**
     * Whether a press of a note is for a control, or is being learned, so that it must not play. A stick of a game controller is a button
     * for what is pressed, and a knob for what has a value.
     */
    takes(input, [status, number]) {
      if (!connected) return false
      if (saved.surfaces.some(s => s.input === input)) return true
      const type = status >> 4 === 11 ? 'cc' : 'note'
      if (saved.assignments.some((a) => a.type === type && a.input === input && a.channel === (status & 15) && a.number === number)) return true
      if (!learningKey || input !== GAMEPAD || (type === 'note' && number < GAMEPAD_BUTTONS)) return !!learningKey
      return learningKey !== LEARN_KNOBS && learningKey.startsWith('pad.') === (type === 'note')
    },
    refresh: emitState,
    close() {
      stopActivity()
      flushCoalescing()
      endTurn()
      if (connected) {
        connected.close()
        connected = null
      }
      access = null
      subscribers.clear()
    },
    assignments: () => saved.assignments.map((a) => ({ ...a })),
    /** What a file of settings holds: as it is saved, with the name of a port in place of its id. `unknown` counts what has none yet. */
    takeAlong() {
      let unknown = 0
      const nameOf = (ports) => (id) => (id === GAMEPAD && GAMEPAD_NAME) || ports?.get(id)?.name || saved.names[id] || (id.startsWith(BY_NAME) ? id.slice(BY_NAME.length) : '')
      const all = renamed(nameOf(access?.inputs), nameOf(access?.outputs))
      const known = (list) => list.filter((item) => (item.input && item.output !== '') || (unknown++, false))
      return { assignments: known(all.assignments), surfaces: known(all.surfaces), knobs: { ...all.knobs, list: known(all.knobs.list) }, unknown }
    },
    /** Takes what `takeAlong` gave on another computer in place of what is here. */
    bring({ assignments, surfaces, knobs: following }) {
      saved = { assignments, surfaces, knobs: following, names: {} }
      const marked = (name) => (name === GAMEPAD_NAME ? GAMEPAD : BY_NAME + name)
      return replace({ ...saved, ...renamed(marked, marked) })
    },
    /** Takes what the setting `controllers` held in this browser, or nothing, in place of what is here. */
    restore: (raw) => replace(parseSaved(raw)),
  }
}
