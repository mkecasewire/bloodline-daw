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
  pad: 4,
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

/** The kinds of a press on the clip launcher; see `app_control_gesture`. */
const PADS = { cell: 0, row: 1, stop: 2, stopAll: 3, backAll: 4, capture: 5, up: 6, down: 7, left: 8, right: 9 }
const PAD_NAMES = {
  stopAll: 'Stop grid', backAll: 'All back', capture: 'Capture', up: 'Pads up', down: 'Pads down', left: 'Pads left', right: 'Pads right',
  play: 'Play', halt: 'Stop', record: 'Record', loop: 'Loop',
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
    colours: [],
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
    } else if (cols[0] === 'G' && cols.length >= 3) {
      snap.capture = cols[1] === '1'
      snap.grid = cols[2].split(',')
    } else if (cols[0] === 'C' && cols.length === 2) {
      snap.colours = cols[1].split(',')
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

/** The parts of `pad.cell.0.1`, or null for another parameter. */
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
  if (pad) return formatPad(pad)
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
 * Only resume saved pads if MIDI permission has already been granted.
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

  /** The assignments as the page lists them: the cells of one box are one entry. */
  function listed() {
    const lists = new Map()
    saved.assignments.forEach((a, i) => {
      const key = a.parameter.startsWith('pad.cell.') ? `${a.input} cells` : i
      lists.set(key, [...(lists.get(key) ?? []), a])
    })
    return [...lists.values()]
  }

  function emitState() {
    refreshSnapshot()
    readPorts()
    const [pairIn, pairOut] = currentPairIndices()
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
      } else lines.push('L' + formatTarget(snap, learningKey))
    }
    if (saved.assignments.some(a => a.parameter.startsWith('pad.cell.') && inputs.some(i => i.id === a.input))) lines.push('D')
    for (const port of inputs) lines.push(`I${port.name}`)
    for (const port of outputs) lines.push(`O${port.name}`)
    lines.push(`P${pairIn} ${pairOut}`)
    for (const list of listed()) {
      const [a] = list
      lines.push(list.length > 1 ? `A${list.length} pads of ${access?.inputs.get(a.input)?.name ?? 'a box'} for cells` : `A${formatTarget(snap, a.parameter)} (${formatBinding(a)})`)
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
    }
    if (learningKey?.startsWith('pad.') ? !connected.learning() : changed) {
      learningKey = null
      emitState()
    } else if (learningKey === 'pad.fill' || learningKey === 'pad.teach') emitState()
  }

  const program = {
    // One snapshot per grid, not one round trip through wasm for each individual lamp.
    refreshPads: refreshSnapshot,
    colour(key) {
      const pad = padOf(key)
      if (pad?.name === 'cell') return parseInt(snap.colours[pad.row]?.[pad.col], 16)
    },
    get(key) {
      const pad = padOf(key)
      if (pad) return lampOf(snap, pad)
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
      const pad = padOf(key)
      if (pad) {
        // Straight to the engine: the lamps and the page come after.
        const { name, row, col } = pad
        if (name in PADS) gesture(OP.pad, PADS[name], row, col)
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
    async resume() {
      if (!saved.assignments.some(a => a.parameter.startsWith('pad.'))) return true
      const sysex = saved.surfaces.length > 0
      const permission = await navigator?.permissions?.query({ name: 'midi', sysex }).catch(() => null)
      if (connected || learningKey) return true
      return permission?.state === 'granted' && reconnect()
    },
    dark() {
      connected?.dark()
      lastSnapshotText = ''
    },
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
      const gone = listed()[index]
      if (!gone) return
      saved = {
        ...saved,
        assignments: saved.assignments.filter((a) => !gone.includes(a)),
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
    /** Whether a press of a note is for a control, or is being learned, so that it must not play. */
    takes: (input, [status, number]) => !!connected && (!!learningKey || saved.assignments.some((a) => a.type === 'note' && a.input === input && a.channel === (status & 15) && a.number === number)),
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
