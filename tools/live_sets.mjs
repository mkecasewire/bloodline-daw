// Imports Ableton Live sets in the built app without a browser, checks each result, and says what was lost how often.
//
//   node tools/live_sets.mjs                           the made-up sets of tools/live_sets/
//   node tools/live_sets.mjs folder                    every .als file in a folder and the folders inside it
//
//   --save report.json      keep the numbers
//   --compare report.json   name what is different from numbers kept earlier, by this build or another
//   --build ../other        import with another built checkout, which must have `app_live_report`
//   --paths                 also print the file behind each set that has a fault or was refused
//
// It needs node tools/build.mjs first, and no recordings: silent ones of the right length take their place.
//
// Without --paths, the output and the kept numbers name only devices. What people wrote is taken out of a set before the
// import whose sentences are reported, so such a name never reaches them. A set is called by a part of its checksum.
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
// The lowest rate the app takes.
const RATE = 8000
const ENGINE_RATE = 48000
const BLOCK = 128
const SILENCE = new Float32Array(1 << 16)
const MAX_XML = 128 * 2 ** 20
// Beats by which a clip may be off.
const NEAR = 0.002

const encode = (text) => new TextEncoder().encode(text)
const parse = (bytes) => JSON.parse(new TextDecoder().decode(bytes))
const sum = (list) => list.reduce((a, b) => a + b, 0)

/** The app and the engine of a built checkout. */
export async function openBuild(root = ROOT) {
  const compile = async (name) => new WebAssembly.Module(await readFile(join(root, 'dist', name)))
  const [wasm, app, engine] = await Promise.all([import(pathToFileURL(resolve(root, 'web/wasm.js')).href), compile('app.wasm'), compile('engine.wasm')])
  return { wasm, app, engine }
}

/** The set without anything that a person wrote: names of tracks, clips, scenes and racks, notes to oneself, files and folders. */
export function withoutNames(xml) {
  const files = new Map()
  const file = (path) => {
    if (!files.has(path)) files.set(path, `file${files.size}.wav`)
    return files.get(path)
  }
  // The name of a plugin is that of a device.
  return xml.split(/(<PluginDesc>.*?<\/PluginDesc>)/s).map((part, i) => i % 2 ? part : part
    .replace(/<FileRef( [^>]*)?>.*?<\/FileRef>/gs, (whole) => {
      // Up to Live 10 a file has a name, a list of folders and its whole path in hexadecimal numbers.
      const path = /<Path Value="([^"]*)"/.exec(whole)?.[1] || whole.match(/<(RelativePathElement|Name) .*?>|<Data>[^<]*/gs)?.join('')
      const size = /<(OriginalFileSize|FileSize) Value="[^"]*" ?\/>/.exec(whole)?.[0] ?? ''
      return path ? `<FileRef><Path Value="${file(path)}" />${size}</FileRef>` : '<FileRef />'
    })
    // Any other words may be somebody's, except those the importer reads: where sound goes, and which plugin it is.
    .replace(/<([\w.]+)((?: Id="[^"]*")?) Value="([^"]*)"/g, (whole, tag, id, value) => {
      const kept = (/^([-+.\deE]*|true|false)$/.test(value) && !/Name$|^Annotation$/.test(tag)) || tag === 'Target' || tag === 'BranchDeviceId'
        || (tag === 'Path' && /^file\d+\.wav$/.test(value)) || (tag === 'BrowserContentPath' && value.startsWith('query:Plugins#'))
      return kept ? whole : `<${tag}${id} Value="${tag === 'EffectiveName' ? 'Name' : ''}"`
    })).join('')
}

/** The clips on the timeline of each track, as the set has them. Read apart from the importer, to check it. */
export function clipsOf(xml) {
  const tracks = []
  const open = []
  let clip
  for (const [, close, tag, attributes, empty] of xml.matchAll(/<(\/?)([\w.]+)((?:[^<>"]|"[^"]*")*?)(\/?)>/g)) {
    if (close) {
      open.pop()
      if (clip && open.length < clip.depth) clip = undefined
      continue
    }
    const inside = open.at(-1)
    if (inside === 'Tracks' && open.length === 3 && (tag === 'MidiTrack' || tag === 'AudioTrack' || tag === 'GroupTrack')) tracks.push(Object.assign([], { group: tag === 'GroupTrack' }))
    if (inside === 'Events' && open.at(-2) === 'ArrangerAutomation' && open.at(-4) === 'MainSequencer' && (tag === 'MidiClip' || tag === 'AudioClip')) {
      clip = { audio: tag === 'AudioClip', depth: open.length + 1, values: new Map(), markers: [] }
      tracks.at(-1)?.push(clip)
    } else if (clip) {
      if (tag === 'WarpMarker') clip.markers.push(['BeatTime', 'SecTime'].map((name) => Number(new RegExp(`${name}="([^"]*)"`).exec(attributes)?.[1])))
      const value = /^ Value="([^"]*)"/.exec(attributes)
      if (value) clip.values.set([...open.slice(clip.depth), tag].join('/'), value[1])
    }
    if (!empty) open.push(tag)
  }
  return tracks.map((clips) => Object.assign(clips.map(({ audio, values, markers }) => {
    const number = (name) => Number(values.get(name) ?? 0)
    const [start, end] = [number('CurrentStart'), number('CurrentEnd')]
    if (values.get('Disabled') === 'true' || !(end > start) || start < 0) return
    let from = number('Loop/LoopStart') + number('Loop/StartRelative')
    if (audio && values.get('IsWarped') === 'true') {
      // The second of the recording at which the clip begins.
      markers.sort((a, b) => a[0] - b[0])
      const [a, b] = markers
      const next = markers.findIndex(([beat], i) => i > 0 && beat >= from)
      const [p, q] = next > 0 ? [markers[next - 1], markers[next]] : from < a?.[0] ? [a, b] : [markers.at(-2), markers.at(-1)]
      if (p && q) from = p[1] + (from - p[0]) * (q[1] - p[1]) / (q[0] - p[0])
    }
    const seconds = number('SampleRef/DefaultDuration') / number('SampleRef/DefaultSampleRate')
    const looped = values.get('Loop/LoopOn') === 'true'
    // Without a loop it may begin after the recording has ended, or end before it begins.
    return { audio, start, end, silent: audio && (from < -1e-6 || !(from < seconds - 0.001)), looped }
  }).filter(Boolean), { group: clips.group }))
}

class Fault extends Error {}

/** What the app makes of one set. `faults` are sentences without names. */
export function importSet(build, xml) {
  const result = { faults: [], ms: 0, mb: 0, numbers: {}, came: [], changed: [], leftOut: [] }
  let step = 'reading the set'
  try {
    run(build, xml, result, (name) => (step = name))
  } catch (error) {
    if (!(error instanceof Fault) && !(error instanceof WebAssembly.RuntimeError)) throw error
    result.faults.push(error instanceof Fault ? error.message : `The app stopped with an error while ${step}.`)
  }
  return result
}

function run({ wasm, app, engine }, xml, result, step) {
  const need = (ok, message) => {
    if (!ok) throw new Fault(message)
  }
  const x = wasm.instantiate(app)
  const h = x.open_surface(1440, 900, 0)
  const read = (name, Type, ...args) => wasm.pull(x, Type, (ptr, length) => x[name](h, ...args, ptr, length))
  const give = (name, ...arrays) => !!wasm.lend(x, arrays, (...slices) => x[name](h, ...slices))
  const bytes = encode(xml)
  let begun = performance.now()
  const opened = give('app_live_open', encode('Set'), bytes)
  result.ms += performance.now() - begun
  if (!opened) {
    result.refused = parse(read('app_live_report', Uint8Array)).notice.replace('Set was not imported: ', '')
    return
  }
  const { files, sources } = parse(read('app_live_needs', Uint8Array))
  need(give('app_live_found', new Uint8Array(files.length).fill(1)), 'The app does not take one answer for each file.')

  step('taking the recordings')
  const silence = wasm.alloc(x, SILENCE.byteLength)
  new Float32Array(x.memory.buffer, silence, SILENCE.length).set(SILENCE)
  const lengths = new Map()
  let full = 0
  const ids = sources.map(({ file, map }) => {
    const frames = Math.max(8, Math.ceil((map.at(-1) ?? files[file].seconds) * RATE))
    const id = frames < 2 ** 31 ? wasm.lend(x, [encode('Recording')], (ptr, length) => x.app_import_begin(h, ptr, length, RATE, 1, frames)) : 0
    if (!id) full++
    for (let at = 0; id && at < frames; at += SILENCE.length) {
      const n = Math.min(SILENCE.length, frames - at)
      need(x.app_import_feed(h, id, silence, n, silence, n), 'The app does not take a recording to its end.')
    }
    lengths.set(id, frames)
    return id
  })

  step('making the song')
  begun = performance.now()
  need(give('app_live_build', Uint32Array.from(ids)), 'The project does not accept the song.')
  result.ms += performance.now() - begun
  result.mb = x.memory.buffer.byteLength / 1e6
  const { came, changed, left_out: leftOut } = parse(read('app_live_report', Uint8Array))
  Object.assign(result, { came, changed, leftOut })
  if (full) result.leftOut.push(`${full} ${full === 1 ? 'recording' : 'recordings'} that the project has no room for.`)

  step('saving the song')
  const saved = read('app_save', Uint8Array)
  const { project, notes } = parse(saved)
  Object.assign(result.numbers, count(project, new Set(notes.map(({ id }) => id))))
  if (!full) checkClips(clipsOf(xml), project, result)

  step('opening the saved song')
  const y = wasm.instantiate(app)
  const other = y.open_surface(1440, 900, 0)
  if (!wasm.lend(y, [saved], (ptr, length) => y.app_load(other, ptr, length))) result.faults.push('The saved song does not open again.')
  else if (!isDeepStrictEqual(parse(wasm.pull(y, Uint8Array, (ptr, length) => y.app_save(other, ptr, length))), parse(saved))) result.faults.push('The saved song is different after opening it.')

  step('stretching its clips')
  for (;;) {
    const [id, sample, speed, , , dur] = read('app_stretch_next', Float64Array)
    if (!id) break
    x.app_stretch_done(h, id, Math.ceil((dur ? dur * RATE : lengths.get(sample)) / speed))
  }

  step('playing the song')
  const plan = read('app_plan', Float64Array, 0)
  const e = wasm.instantiate(engine)
  const player = e.bl_open(ENGINE_RATE)
  const code = wasm.lend(e, [plan], (ptr, length) => e.bl_plan(player, ptr, length))
  if (code) result.faults.push(`The engine refuses the song, with code ${code}.`)
  else {
    // The song has no sound without its recordings, but instruments and effects run.
    const out = wasm.alloc(e, BLOCK * 8)
    const ends = wasm.planSeconds(plan)
    for (const at of [0, ends / 3, (2 * ends) / 3]) {
      e.bl_play(player, at)
      for (let i = 0; i < 20; i++) e.bl_render(player, out, BLOCK, out + BLOCK * 4, BLOCK)
      if (!new Float32Array(e.memory.buffer, out, BLOCK * 2).every(Number.isFinite)) return void result.faults.push('The engine plays numbers that are not finite.')
    }
  }
}

// `RETURN` in session/session.blood.
const RETURN = 2
const isTrack = ({ kind }) => !kind

function count({ tracks, clips, cells, main_effects: main, main_lanes: mainLanes }, lists) {
  const devices = [...tracks.flatMap((track) => [...track.effects, ...track.instrument ? [track.instrument] : []]), ...main]
  return {
    tracks: tracks.filter(isTrack).length, 'groups and returns': tracks.filter((track) => !isTrack(track)).length, 'audio clips': clips.filter(({ sample }) => !lists.has(sample)).length,
    'note clips': clips.filter(({ sample }) => lists.has(sample)).length, 'clips in the launcher': cells.filter(({ clip }) => clip).length,
    'instruments and effects': devices.length, 'automation lanes': mainLanes.length + sum(tracks.map(({ lanes }) => lanes.length)),
  }
}

/** Whether every clip of the set is in the song at its place, unless the report counts it. */
/**
 * The tracks of the song by id, each with its track in the set. Both are in the same order. A track with a rack whose chains
 * run side by side is a group in the song, with a track for each chain that has the clips too.
 */
function pairs(wanted, tracks) {
  const rest = tracks.filter(({ kind }) => kind !== RETURN)
  const found = []
  for (const set of wanted) {
    const next = rest.shift()
    if (!next) break
    if (isTrack(next)) found.push([next.id, set])
    else if (!set.group) {
      const groups = new Set([next.id])
      while (groups.has(rest[0]?.group)) {
        const inside = rest.shift()
        if (isTrack(inside)) found.push([inside.id, set])
        else groups.add(inside.id)
      }
    }
  }
  return found
}

function checkClips(wanted, project, result) {
  // A list if the tempo changes. Clips that do not follow it then end at a beat that is not worked out here.
  const { bpm } = project
  const steady = Number.isFinite(bpm)
  const tracks = project.tracks.filter(isTrack)
  const made = new Map(tracks.map(({ id }) => [id, []]))
  for (const { track, start, dur, tempo } of project.clips) made.get(track)?.push({ start, end: start + (dur * (tempo || bpm)) / 60, sure: steady || !!tempo })
  let [missing, late, short, outside] = [0, 0, 0, 0]
  for (const [id, set] of pairs(wanted, project.tracks)) {
    const clips = made.get(id).sort((a, b) => a.start - b.start)
    const own = set.sort((a, b) => a.start - b.start)
    let first = 0
    for (const { audio, start, end, silent } of own) {
      while (first < clips.length && clips[first].start < start - NEAR && !(clips[first].end > start + NEAR)) first++
      let last = first
      while (last < clips.length && clips[last].start < end - 1e-9) last++
      if (last === first) {
        if (!silent) missing++
        continue
      }
      if (!silent && Math.abs(clips[first].start - start) > NEAR) late++
      if (!audio && Math.abs(clips[last - 1].end - end) > NEAR) short++
    }
    let at = 0
    for (const { start, end, sure } of clips) {
      while (at + 1 < own.length && own[at + 1].start <= start + NEAR) at++
      const place = own[at]
      if (!place || start < place.start - NEAR || (sure && end > place.end + NEAR)) outside++
    }
  }
  // Tracks beyond the most that fit are named as such.
  const told = sum(result.leftOut.map((text) => Number(/^(\d+) (?:clips?\b(?! of the Session)|audio clips? that plays? )/.exec(text)?.[1] ?? 0)))
  if (missing > told) result.faults.push('Clips are missing, and the report does not say so.')
  if (late) result.faults.push('Clips begin at another place than in the set.')
  if (short) result.faults.push('Note clips end at another place than in the set.')
  if (outside) result.faults.push('Clips lie where the set has none.')
}

const COUNTED = '(tracks?|groups?|returns?|audio clips?|note clips?|clips?|notes?|clips? or scenes?|clips or scenes|scenes?|rows?|sends?|lanes?|settings?|effects?|pads?|devices?|markers?|compressors?|pieces?|automation lanes?|more recordings?|recordings?|MIDI effects?)'

/** A sentence of the report in the form that all sets share: without the tracks it is about, and with N for numbers. */
export function shared(text) {
  return text.replace(/^Name(, Name)*( and \d+ more)?: /, '')
    .replace(new RegExp(`\\b\\d+ ${COUNTED}\\b`, 'g'), (_, what) => `N ${what.replace(/^(\w+(?: \w+)?)$/, (word) => word.endsWith('s') ? word : `${word}s`)}`)
    .replace(/(\bN [a-z ]+? that) is /, '$1 are ').replace(/(\bN [a-z ]+? that) plays /, '$1 play ').replace(/ on Name(, Name)*( and \d+ more)?\.$/, '.').replace(/: \d+\.$/, ': N.').replace(/, \d+ of them/, ', N of them').replace(/ \(\d+\)/g, ' (N)')
    .replace(/^\d+ audio files?, missing or not readable: .*/, 'N audio files, missing or not readable.').replace(/( of pads (?:with more than|that only).*?): .*/, '$1.').replace(/^The tempo of \d+/, 'The tempo of N')
}

/** Imports a set, and once more without names for the sentences. */
export function checkSet(build, xml) {
  const made = importSet(build, xml)
  const told = made.refused === undefined ? importSet(build, withoutNames(xml)) : made
  // One sentence can name several devices or settings, and each counts for itself.
  const apart = (text) => {
    const [, head, names, tail] = /^(Live's |.*?: the set has no value for )(.*?)(?: became the closest effect here, with its settings|(\. Our usual value is used))\.$/.exec(text) ?? []
    return names ? names.split(', ').map((name) => tail ? `${head}${name}${tail}.` : `${name} became the closest effect here, with its settings.`) : [text]
  }
  const sentences = (list) => [...new Set(list.map(shared).flatMap(apart))].sort()
  return {
    ...made, ...(made.refused && { refused: shared(made.refused) }), ms: Math.round(made.ms), mb: Math.round(made.mb), faults: [...new Set(made.faults)],
    came: sentences(told.came), changed: sentences(told.changed), leftOut: sentences(told.leftOut),
  }
}

async function* setsIn(folder) {
  const entries = await readdir(folder, { withFileTypes: true, recursive: true })
  const paths = entries.filter((entry) => entry.isFile() && /\.als$/i.test(entry.name) && !entry.name.startsWith('._')).map((entry) => join(entry.parentPath ?? entry.path, entry.name))
  for (const path of paths.sort()) yield { path, data: await readFile(path) }
}

/** Unpacks a set. Answers with why not, in the words of the page. */
function unpack(data) {
  if (data[0] !== 0x1f || data[1] !== 0x8b) return { refused: 'it is not an Ableton Live set' }
  try {
    return { xml: gunzipSync(data, { maxOutputLength: MAX_XML }).toString('utf8') }
  } catch (error) {
    return { refused: error.code === 'ERR_BUFFER_TOO_LARGE' ? 'the set is too large' : 'the file is damaged' }
  }
}

/** Lines of `[times, text]`, the most frequent first. */
function often(results, pick) {
  const times = new Map()
  for (const result of results) for (const text of pick(result)) times.set(text, (times.get(text) ?? 0) + 1)
  return [...times].map(([text, n]) => [n, text]).sort((a, b) => b[0] - a[0] || a[1].localeCompare(b[1]))
}

const middle = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0

/** The report over all sets as text. */
export function summary(results) {
  const read = results.filter(({ refused }) => refused === undefined)
  const faulty = results.filter(({ faults }) => faults.length)
  const lines = [`${results.length} sets: ${read.length} read, ${results.length - read.length} refused, ${faulty.length} with a fault.`]
  const list = (title, rows) => {
    if (rows.length) lines.push('', title, ...rows.map(([n, text]) => `${String(n).padStart(6)}  ${text}`))
  }
  const [ms, mb] = [read.map((r) => r.ms), read.map((r) => r.mb)]
  if (read.length) lines.push(`Time for a set: ${middle(ms)} ms as a rule, ${Math.max(...ms)} ms at most. Memory: ${middle(mb)} MB as a rule, ${Math.max(...mb)} MB at most.`)
  list('Faults, by the number of sets', often(results, ({ faults }) => faults))
  for (const { set, faults } of faulty) lines.push(`        ${set}: ${faults.join(' ')}`)
  list('Refused', often(results, ({ refused }) => (refused === undefined ? [] : [refused])))
  const totals = new Map()
  for (const { numbers } of read) for (const [what, n] of Object.entries(numbers)) totals.set(what, (totals.get(what) ?? 0) + n)
  list('Came in, from all sets together', [...totals].map(([what, n]) => [n, what]))
  list('Changed, by the number of sets', often(read, ({ changed }) => changed))
  list('Left out, by the number of sets', often(read, ({ leftOut }) => leftOut))
  return lines.join('\n')
}

/** What is different between two lists of results, by set. Times and memory do not count. */
export function differences(before, now) {
  const lines = []
  const old = new Map(before.map((result) => [result.set, result]))
  const gone = before.length - now.filter(({ set }) => old.has(set)).length
  const fresh = now.filter(({ set }) => !old.has(set)).length
  if (gone || fresh) lines.push(`${gone} sets are not there any more, and ${fresh} are new.`)
  const changed = new Map()
  for (const result of now) {
    const was = old.get(result.set)
    if (!was) continue
    const texts = []
    if (was.refused !== result.refused) texts.push(result.refused === undefined ? 'read now, refused before' : `refused now: ${result.refused}`)
    for (const [kind, title] of [['faults', 'fault'], ['changed', 'changed'], ['leftOut', 'left out']]) {
      for (const text of result[kind]) if (!was[kind].includes(text)) texts.push(`new, ${title}: ${text}`)
      for (const text of was[kind]) if (!result[kind].includes(text)) texts.push(`gone, ${title}: ${text}`)
    }
    for (const what of new Set([...Object.keys(was.numbers), ...Object.keys(result.numbers)])) {
      const step = (result.numbers[what] ?? 0) - (was.numbers[what] ?? 0)
      if (step) texts.push(`${step > 0 ? 'more' : 'fewer'} ${what}`)
    }
    for (const text of texts) changed.set(text, [...(changed.get(text) ?? []), result.set])
  }
  for (const [text, sets] of [...changed].sort((a, b) => b[1].length - a[1].length)) lines.push(`${String(sets.length).padStart(6)}  ${text}${sets.length <= 3 ? `  (${sets.join(', ')})` : ''}`)
  return lines.length ? lines.join('\n') : 'No set came out differently.'
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { save: { type: 'string' }, compare: { type: 'string' }, build: { type: 'string' }, paths: { type: 'boolean' } } })
  const build = await openBuild(values.build && resolve(values.build))
  const results = []
  const paths = new Map()
  const add = (set, result) => {
    results.push({ set, ...result })
    if (process.stderr.isTTY) process.stderr.write(`\r${results.length} sets`)
  }
  if (positionals.length) {
    for await (const { path, data } of setsIn(resolve(positionals[0]))) {
      const set = createHash('sha256').update(data).digest('hex').slice(0, 8)
      if (paths.has(set)) continue
      paths.set(set, path)
      const { xml, refused } = unpack(data)
      add(set, xml === undefined ? { refused, faults: [], ms: 0, mb: 0, numbers: {}, came: [], changed: [], leftOut: [] } : checkSet(build, xml))
    }
  } else {
    const { madeUpSets } = await import('./live_sets/sets.mjs')
    for (const { name, xml } of madeUpSets()) add(name, checkSet(build, xml))
  }
  if (process.stderr.isTTY) process.stderr.write('\r')
  console.log(summary(results))
  if (values.paths) for (const { set, faults, refused } of results) if (paths.has(set) && (faults.length || refused !== undefined)) console.log(`${set}  ${paths.get(set)}`)
  if (values.compare) console.log(`\nDifferent from ${values.compare}, by the number of sets\n${differences(JSON.parse(await readFile(values.compare, 'utf8')), results)}`)
  if (values.save) await writeFile(values.save, `${JSON.stringify(results, null, 1)}\n`)
  if (!results.length) throw Error('There is no .als file in that folder.')
  if (results.some(({ faults }) => faults.length)) process.exitCode = 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
