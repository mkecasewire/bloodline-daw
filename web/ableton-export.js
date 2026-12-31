// Live 12 arrangement XML. Work from a single snapshot of the same song that Save writes.
import { encodeSampleWavFloat32 } from './dawproject-import.js'
import { zipFiles } from './export-zip.js'
import { fileName } from './stems.js'
import { beatSeconds } from './tempo.js'

const escape = (s) => String(s).toWellFormed().replace(/[\u0000-\u001f\ufffe\uffff]/g, ' ')
  .replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const v = (tag, x) => `<${tag} Value="${escape(x)}" />`
const all = (items, fn) => items.map(fn).join('')
// Inverse of live_colour in app/live_song.blood.
const colour = (index) => [14, 1, 3, 4, 6, 8, 10, 0, 2, 13, 9, 12][index] ?? 14

function signatures(meter) {
  const changes = Array.isArray(meter) ? meter : [{ bar: 0, beats: meter }]
  let beat = 0, bar = 0, length = 4
  return changes.map((s) => {
    beat += (s.bar - bar) * length
    bar = s.bar
    const unit = s.value ?? 4
    length = s.beats * 4 / unit
    return { beat, value: Math.log2(unit) * 99 + s.beats - 1 }
  })
}

// Live counts from the start, so a locator says where bar 1 is, together with the part that begins there.
function locatorsOf(p) {
  const markers = p.markers ?? [], one = p.beats_per_bar?.[0]?.one
  if (!one) return markers
  const last = p.beats_per_bar.findLast((s) => s.bar <= one)
  const beat = signatures(p.beats_per_bar)[p.beats_per_bar.indexOf(last)].beat + (one - last.bar) * last.beats * 4 / (last.value ?? 4)
  const here = (m) => Math.abs(m.beat - beat) < 1e-6
  if (markers.some(here)) return markers.map((m) => here(m) ? { ...m, name: `Bar 1: ${m.name}` } : m)
  return [...markers, { beat, name: 'Bar 1' }].sort((a, b) => a.beat - b.beat)
}

/** What to say after an export if Live numbers the bars otherwise, or nothing. */
export function liveCounts({ project: { beats_per_bar: meter } }) {
  const one = meter?.[0]?.one
  return one ? ` Live counts from the start of the song: bar 1 is bar ${one + 1} there, with a locator named Bar 1.` : ''
}

function tempos(bpm) {
  if (!Array.isArray(bpm)) return [{ beat: 0, value: bpm }]
  const points = []
  for (const { beat, bpm: value, ramp } of bpm) {
    if (!ramp && points.length) points.push({ beat, value: points.at(-1).value })
    points.push({ beat, value })
  }
  return points
}

// An unwarped clip lasts a fixed number of seconds even through a tempo ramp.
function after(start, seconds, bpm) {
  if (!Array.isArray(bpm)) return start + seconds * bpm / 60
  const target = beatSeconds(start, bpm) + seconds
  let lo = start, hi = start + seconds * Math.max(...bpm.map((x) => x.bpm)) / 60
  for (let i = 0; i < 40; i++) {
    const mid = (hi + lo) / 2
    if (beatSeconds(mid, bpm) < target) lo = mid
    else hi = mid
  }
  return hi
}

// Points [beat, value] of a curve that is saved as one list of numbers.
const pairs = (xs) => Array.from({ length: xs.length / 2 }, (_, i) => [xs[2 * i], xs[2 * i + 1]])

// The wheels under a list of notes, by the number that their bent lines name.
const WHEELS = ['bend', 'modulation', 'pressure']

// One of them, with straight pieces for a line that is bent itself.
function wheel(list, which) {
  const points = pairs(list[WHEELS[which]] ?? []), bows = new Map()
  for (let i = 0; i < list.bows?.length; i += 3) if (list.bows[i] === which) bows.set(list.bows[i + 1], list.bows[i + 2])
  return points.flatMap(([beat, value], i) => {
    const next = points[i + 1], bow = bows.get(i)
    if (!bow || !next) return [[beat, value]]
    const way = (part) => (Math.exp(12 * bow * part) - 1) / (Math.exp(12 * bow) - 1)
    return Array.from({ length: 8 }, (_, k) => [beat + (next[0] - beat) * k / 8, value + (next[1] - value) * way(k / 8)])
  })
}

// How many points of a curve lie before a beat, or also on it.
function count(points, beat, on) {
  let lo = 0, hi = points.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (points[mid][0] < beat || (on && points[mid][0] === beat)) lo = mid + 1
    else hi = mid
  }
  return lo
}

// Where a curve is as it comes to a beat, or as it leaves it.
function place(points, beat, leaves) {
  if (!points.length) return 0
  const k = count(points, beat, leaves), a = points[k - 1], b = points[k]
  if (!a || !b) return (a ?? b)[1]
  return a[1] + (b[1] - a[1]) * (beat - a[0]) / (b[0] - a[0])
}

// The beats of the points of a curve inside a note, counted from its beginning.
const inside = (points, from, length) => points.slice(count(points, from, true), count(points, from + length, false)).map(([beat]) => beat - from)

// What a note does, as events for Live. `value` says where it is as it comes to a beat or leaves it. Nothing if it stays at `rest`.
function noteEvents(turns, length, rest, value) {
  const events = []
  for (const beat of [...new Set([0, ...turns, length])].sort((a, b) => a - b)) {
    if (beat > 0) events.push([beat, value(beat, false)])
    if (beat < length && value(beat, true) !== events.at(-1)?.[1]) events.push([beat, value(beat, true)])
  }
  return events.some(([, x]) => x !== rest) ? events : []
}

// The bend of one note in the units of Live, 8192 for 48 semitones: its own, and that of the wheel under it. A set has no place for how far
// the wheel bends, which is a setting of the instrument, so the notes hold it all.
const noteBend = (own, wheel, range, at, length) => noteEvents([...inside(own, 0, length), ...inside(wheel, at, length)], length, 0, (beat, leaves) => {
  const semitones = place(own, beat, leaves) + range * place(wheel, at + beat, leaves)
  return Math.min(8191, Math.max(-8192, Math.round(semitones / 48 * 8192)))
})

// Its slide or its pressure, from 0 to 127. A slide of ours goes from -1 to 1.
const noteMove = (own, length, rest, reach) => noteEvents(inside(own, 0, length), length, rest, (beat, leaves) =>
  Math.min(127, Math.max(0, Math.round(rest + reach * place(own, beat, leaves)))))

function midi(list, id, range) {
  const turns = wheel(list, 0), curves = new Map(), lists = []
  for (let i = 0; i < list.curves?.length;) {
    const [note, ...sizes] = list.curves.slice(i, i + 4)
    i += 4
    curves.set(note, sizes.map((n) => pairs(list.curves.slice(i, i += 2 * n))))
  }
  const keys = new Map()
  const odds = new Map()
  for (let i = 0; i < list.odds?.length; i += 4) odds.set(list.odds[i], list.odds[i + 1])
  for (let i = 0; i < list.notes.length; i += 5) {
    const [at, length, key, velocity, muted] = list.notes.slice(i, i + 5)
    if (!keys.has(key)) keys.set(key, [])
    const number = id()
    const [bend, slide, pressure] = curves.get(i / 5) ?? [[], [], []]
    // Live numbers the pitch -2 and the pressure -1. The slide is controller 74.
    for (const [what, moves] of [[-2, noteBend(bend, turns, range, at, length)], [74, noteMove(slide, length, 64, 63)], [-1, noteMove(pressure, length, 0, 127)]]) {
      if (!moves.length) continue
      const events = all(moves, ([beat, value]) => `<PerNoteEvent TimeOffset="${beat}" Value="${value}" />`)
      lists.push(`<PerNoteEventList Id="${id()}" NoteId="${number}" CC="${what}"><Events>${events}</Events></PerNoteEventList>`)
    }
    keys.get(key).push(`<MidiNoteEvent Time="${at}" Duration="${length}" Velocity="${velocity * 127}" OffVelocity="64" IsEnabled="${!muted}" Probability="${odds.get(i / 5) ?? 1}" NoteId="${number}" />`)
  }
  const tracks = all([...keys], ([key, notes]) => `<KeyTrack Id="${id()}"><Notes>${notes.join('')}</Notes>${v('MidiKey', key)}</KeyTrack>`)
  return `<Notes><KeyTracks>${tracks}</KeyTracks><PerNoteEventStore><EventLists>${lists.join('')}</EventLists></PerNoteEventStore><NoteIdGenerator>${v('NextId', id())}</NoteIdGenerator></Notes>`
}

// The modulation and the pressure of the wheels, as envelopes of the clip for these controllers of its track. Live numbers them two higher
// than MIDI does, after the bend and the pressure. `targets` keeps the ids of those that a track uses.
function wheelEnvelopes(list, id, targets) {
  return all([[1, 3], [2, 1]], ([which, controller]) => {
    const points = wheel(list, which).map(([beat, x]) => [beat, Math.round(x * 127)])
    if (!points.some(([, x]) => x)) return ''
    if (!targets.has(controller)) targets.set(controller, id())
    const events = all([[-63072000, points[0][1]], ...points], ([beat, x]) => `<FloatEvent Id="${id()}" Time="${beat}" Value="${x}" />`)
    return `<ClipEnvelope Id="${id()}"><EnvelopeTarget>${v('PointeeId', targets.get(controller))}</EnvelopeTarget>`
      + `<Automation><Events>${events}</Events></Automation><LoopSlot><Value /></LoopSlot></ClipEnvelope>`
  })
}

function audio(c, file, id, beat, warpTempo) {
  const ref = v('RelativePathType', 3) + v('RelativePath', file.path) + v('Path', file.path) + v('Type', 1)
    + v('OriginalFileSize', file.size) + v('OriginalCrc', 0)
  const sample = `<SampleRef><FileRef>${ref}</FileRef>${v('DefaultDuration', file.frames)}${v('DefaultSampleRate', file.rate)}</SampleRef>`
  const pitch = c.pitch ?? 0
  const fades = v('FadeInLength', beat(c.fade_in || 0)) + v('FadeOutLength', beat(c.fade_out || 0))
  const seconds = file.frames / file.rate
  const marker = (s) => `<WarpMarker Id="${id()}" SecTime="${s}" BeatTime="${s * (warpTempo || 120) / 60}" />`
  return sample + v('IsWarped', !!warpTempo) + v('WarpMode', 4) + v('SampleVolume', c.gain)
    + v('PitchCoarse', Math.trunc(pitch)) + v('PitchFine', Math.round((pitch - Math.trunc(pitch)) * 100))
    + `<Fades>${fades}</Fades><WarpMarkers>${marker(0)}${marker(seconds)}</WarpMarkers>`
}

/** Write the arrangement, with one id allocator for tracks, automation targets and events. */
export function liveXml(saved, files, sounds = new Map()) {
  const p = saved.project
  let next = 1
  const id = () => next++
  const tracks = new Map(p.tracks.map((t) => [t.id, id()]))
  const notes = new Map(saved.notes.map((list) => [list.id, list]))
  const returns = p.tracks.filter((t) => t.kind === 2)
  const colours = new Map(p.tracks.map((t) => [t.id, t.colour]))
  const clips = new Map(p.tracks.map((t) => [t.id, []]))
  for (const c of p.clips) clips.get(c.track).push(c)

  function clip(c, file, targets) {
    const list = file ? null : notes.get(c.sample)
    const kind = list ? 'MidiClip' : 'AudioClip'
    const beat = (x) => c.tempo ? x * c.tempo / 60 : after(c.start, x, p.bpm) - c.start
    const length = beat(c.dur)
    const end = c.start + length
    // Live changes speed with pitch unless Warp is on. Fit the recording to its
    // beat span so the offset and end stay put even if the tempo varies inside.
    const warpTempo = c.tempo || (!list && c.pitch && c.dur > 0 ? 60 * length / c.dur : 0)
    const from = warpTempo ? c.offset * warpTempo / 60 : c.offset
    const to = from + (warpTempo ? length : c.dur)
    const loop = v('LoopStart', from) + v('LoopEnd', to) + v('StartRelative', 0) + v('LoopOn', false)
      + v('OutMarker', to) + v('HiddenLoopStart', from) + v('HiddenLoopEnd', to)
    const range = p.tracks.find((t) => t.id === c.track)?.bend_range ?? 2
    const data = list ? midi(list, id, range) : audio(c, file ?? files.get(c.sample), id, beat, warpTempo)
    const moves = list ? wheelEnvelopes(list, id, targets) : ''
    return `<${kind} Id="${id()}" Time="${c.start}">${v('CurrentStart', c.start)}${v('CurrentEnd', end)}<Loop>${loop}</Loop>`
      + v('Name', c.name) + v('Color', colour(c.colour ?? colours.get(c.track))) + v('Disabled', !!c.mute)
      + (moves && `<Envelopes><Envelopes>${moves}</Envelopes></Envelopes>`) + data + `</${kind}>`
  }

  function strip(t, kind, number, content = '', targets = new Map()) {
    const curves = []
    function setting(tag, value, points, type = 'FloatEvent') {
      const target = id()
      if (points?.length) {
        const events = all([{ beat: -63072000, value: points[0].value }, ...points],
          (pt) => `<${type} Id="${id()}" Time="${pt.beat}" Value="${pt.value}" />`)
        curves.push(`<AutomationEnvelope Id="${id()}"><EnvelopeTarget>${v('PointeeId', target)}</EnvelopeTarget><Automation><Events>${events}</Events></Automation></AutomationEnvelope>`)
      }
      return `<${tag}>${v('Manual', value)}<AutomationTarget Id="${target}">${v('LockEnvelope', 0)}</AutomationTarget><ModulationTarget Id="${id()}" /></${tag}>`
    }
    const lane = (target, param) => t.lanes?.find((l) => l.target === target && l.param === param)?.points
    const main = kind === 'MainTrack'
    const sends = main ? '' : all(returns, (r) => {
      const send = t.sends?.find((s) => s.to === r.id)
      return `<TrackSendHolder Id="${id()}">${setting('Send', send?.gain ?? 0, send && lane(send.id, 0))}${v('EnabledByUser', !!send)}</TrackSendHolder>`
    })
    let mixer = setting('Volume', t.gain, lane(0, 0)) + setting('Pan', t.pan ?? 0, lane(0, 1))
      + setting('Speaker', !t.mute) + v('SoloSink', !!t.solo) + `<Sends>${sends}</Sends>`
    if (main) {
      const tempo = tempos(p.bpm), meter = signatures(p.beats_per_bar)
      mixer += setting('Tempo', tempo[0].value, tempo.length > 1 && tempo)
        + setting('TimeSignature', meter[0].value, meter.length > 1 && meter, 'EnumEvent')
    }
    const container = kind === 'MidiTrack' ? 'ClipTimeable' : kind === 'AudioTrack' ? 'Sample' : ''
    const controllers = all([...targets], ([n, target]) => `<ControllerTargets.${n} Id="${target}">${v('LockEnvelope', 0)}</ControllerTargets.${n}>`)
    const wheels = controllers && `<MidiControllers>${controllers}</MidiControllers>`
    const seq = container ? `<MainSequencer><ClipSlotList /><${container}><ArrangerAutomation><Events>${content}</Events></ArrangerAutomation></${container}>${wheels}</MainSequencer>` : ''
    const group = tracks.get(t.group) ?? -1
    const name = v('EffectiveName', t.name) + v('UserName', t.name)
    const route = v('Target', main ? 'AudioOut/External/S0' : group < 0 ? 'AudioOut/Main' : 'AudioOut/GroupTrack')
    return `<${kind} Id="${number}"><Name>${name}</Name>${v('Color', colour(t.colour))}${v('TrackGroupId', group)}`
      + `<TrackDelay>${v('Value', (t.delay || 0) * 1000)}${v('IsValueSampleBased', false)}</TrackDelay>`
      + `<AutomationEnvelopes><Envelopes>${curves.join('')}</Envelopes></AutomationEnvelopes>`
      + `<DeviceChain><AudioOutputRouting>${route}</AudioOutputRouting><Mixer>${mixer}</Mixer>${seq}<DeviceChain><Devices /></DeviceChain></DeviceChain></${kind}>`
  }

  const rows = all([...p.tracks.filter((t) => t.kind !== 2), ...returns], (t) => {
    const number = tracks.get(t.id)
    if (t.kind) return strip(t, t.kind === 1 ? 'GroupTrack' : 'ReturnTrack', number)
    const own = clips.get(t.id)
    const keys = own.filter((c) => notes.has(c.sample))
    const recordings = own.filter((c) => !notes.has(c.sample))
    const useMidi = keys.length || (!recordings.length && t.instrument)
    const targets = new Map()
    let row = useMidi ? strip(t, 'MidiTrack', number, all(keys, (c) => clip(c, null, targets)), targets) : ''
    if (!useMidi || recordings.length) row += strip(t, 'AudioTrack', useMidi ? id() : number, all(recordings, (c) => clip(c)))
    const sound = sounds.get(t.id)
    if (sound) {
      const name = t.name + ' (sound)'
      row += strip({ name, gain: 1, mute: true, colour: t.colour }, 'AudioTrack', id(),
        clip({ name, start: 0, offset: 0, dur: sound.frames / sound.rate, gain: 1, colour: t.colour }, sound))
    }
    return row
  })
  const main = strip({ name: 'Main', gain: p.master_gain, lanes: p.main_lanes }, 'MainTrack', id())
  const locators = all(locatorsOf(p), (m) => `<Locator Id="${id()}">${v('Time', m.beat)}${v('Name', m.name)}</Locator>`)
  const transport = v('LoopOn', p.loop_on) + v('LoopStart', p.loop_start) + v('LoopLength', p.loop_end - p.loop_start)
  const before = all(returns, (r) => `<SendPreBool Id="${id()}" Value="${p.tracks.some((t) => t.sends?.some((s) => s.to === r.id && s.before))}" />`)
  return '<?xml version="1.0" encoding="UTF-8"?>\n<Ableton MajorVersion="5" MinorVersion="12.0_12049" Creator="Bloodline"><LiveSet>'
    + v('NextPointeeId', next) + `<Tracks>${rows}</Tracks>${main}<SendsPre>${before}</SendsPre><Transport>${transport}</Transport>`
    + `<Locators><Locators>${locators}</Locators></Locators><Scenes /></LiveSet></Ableton>`
}

/** Package each recording once. A missing file must never silently turn into an empty track. */
export async function abletonArchive({ saved, sample, render, signal, progress = () => {} }) {
  const name = fileName(saved.project.name)
  const entries = [], files = new Map(), sounds = new Map()
  const notes = new Set(saved.notes.map((l) => l.id))
  const known = new Map(saved.samples.map((s) => [s.id, s]))
  const sources = new Set(), instruments = new Set()
  for (const c of saved.project.clips) {
    if (notes.has(c.sample)) c.mute || instruments.add(c.track)
    else sources.add(c.sample)
  }
  const count = sources.size + (render ? instruments.size : 0)
  let used = 0
  function add(title, blob, frames, rate) {
    const path = `Samples/Imported/${entries.length + 1} ${fileName(title).replace(/\.wav$/i, '')}.wav`
    used += blob.size
    if (used >= 0xffffffff) throw Error('The recordings are too large for a 4 GB ZIP.')
    entries.push({ name: path, blob })
    progress(0.8 * entries.length / count)
    return { path, size: blob.size, frames, rate }
  }
  for (const id of sources) {
    signal?.throwIfAborted()
    const item = known.get(id)
    const found = await sample(id)
    if (!found?.channels?.[0]?.length) throw Error(`Recording missing: ${item?.name || id}`)
    files.set(id, add(item?.name || String(id), new Blob([encodeSampleWavFloat32(found)]), found.channels[0].length, found.rate))
  }
  if (render) for (const t of saved.project.tracks) {
    if (!instruments.has(t.id)) continue
    signal?.throwIfAborted()
    const { blob, frames, rate } = await render(t.id)
    sounds.set(t.id, add(t.name + ' (sound)', blob, frames, rate))
  }
  signal?.throwIfAborted()
  const xml = liveXml(saved, files, sounds)
  const stream = new Blob([xml]).stream().pipeThrough(new CompressionStream('gzip'))
  entries.unshift({ name: name + '.als', blob: await new Response(stream).blob() })
  return { name: name + ' Live.zip', note: liveCounts(saved), blob: await zipFiles(entries, (f) => progress(0.8 + 0.2 * f), signal) }
}
