// A person's settings in one file, to take along to another computer: a tar archive like that of a backup. What is in it comes
// from anybody. See "A file of settings" in docs/architecture.md.
import { isOwnTheme, MOTION, READY_OWN_KEYS, SIZES, THEMES, TRACK_SETS } from './appearance.js'
import { NOTE_CHOICES } from './note-names.js'
import { header, padded, tarEntry } from './backup.js'
import { crcUpdate } from './bundle.js'
import { MODES, parseKnobs } from './follow-knobs.js'
import { LANGUAGES } from './i18n.js'
import { pluginTags } from './plugin-tags.js'
import { lend, pull } from './wasm.js'

export const SETTINGS_FILE = /\.bloodsettings$/i
const FORMAT = 1
const HEAD = 'bloodline-settings.json'
const VALUES = 'settings.json'
const SOUNDS = 'sounds.bloodsounds'
const END = 'end.json'
const MAX_FILE = 2 * 1024 ** 3
const MAX_JSON = 8 * 1024 ** 2
const MAX_ENTRIES = 1000
const MAX_LEFT = 50
const MAX_LIST = 1000
const MAX_TEXT = 65536
const PIECE = 1024 ** 2
// From here on the numbers of sounds are those of one browser; see `OWN_CODE` in app/sound_browser.blood.
const OWN_CODE = 1e15

export const GROOVES = 'bloodline-grooves'
export const KEY_NAMES = 'bloodline-key-names'

const encode = (text) => new TextEncoder().encode(text)
const decode = (bytes) => new TextDecoder().decode(bytes)
const isText = (value, most) => typeof value === 'string' && value.length <= most
const isName = (value, most) => isText(value, most) && !!value.trim()
export const whole = (value, from, to) => Number.isInteger(value) && value >= from && value <= to
const between = (value, from, to) => Number.isFinite(value) && value >= from && value <= to
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
const quoted = (names) => names.map((name) => `“${name}”`).join(', ')

// Each of these gives a value of which only known fields are left, or undefined for one that cannot be used.
const oneOf = (list) => (value) => (list.includes(value) ? value : undefined)
const flag = (value) => (typeof value === 'boolean' ? value : undefined)
const height = (value) => (between(value, 0, 10000) ? value : undefined)

/** The usable ones of a list, without a word for the others but their number through `lost`. */
function each(list, most, read, lost) {
  if (!Array.isArray(list) || list.length > most) return undefined
  const kept = list.map(read).filter((item) => item !== undefined)
  if (kept.length < list.length) lost(list.length - kept.length)
  return kept
}

/** Favourite and last used sounds, without those that a person made: their numbers mean nothing in another browser. */
export function favourites(value, most = OWN_CODE - 1) {
  const codes = (list, longest) => (Array.isArray(list) && list.length <= longest ? list.filter((code) => whole(code, 0, most)) : null)
  const [stars, used] = [codes(value?.stars, 2000), codes(value?.used, 30)]
  if (!stars || !used) return undefined
  const marks = { stars: stars.slice(0, 1000), used }
  // Each record is checked against the current catalog in the app. Keep
  // the others when a record has been damaged in transit.
  if (Array.isArray(value.starts)) {
    const starts = value.starts.filter((row) => isText(row, MAX_TEXT)).slice(0, 256)
    if (starts.length && JSON.stringify(starts).length <= 900000) marks.starts = starts
  }
  return marks
}

function clicks(value) {
  const { level, sound, parts, time } = value ?? {}
  return Number.isFinite(level) && whole(sound, 0, 2) && whole(parts, 1, 4) && whole(time, 0, 2) ? { level, sound, parts, time } : undefined
}

export function controllers(value, lost, longest = 200) {
  const assignments = each(value?.assignments, 4096, (item) => {
    const { input, channel, type, number, parameter, mode } = item ?? {}
    return isName(input, longest) && whole(channel, 0, 15) && ['note', 'cc'].includes(type) && whole(number, 0, 127)
      && isText(parameter, 100) && /^[\w.]+$/.test(parameter) && (mode === 'button' || MODES.includes(mode))
      ? { input, channel, type, number, parameter, mode } : undefined
  }, lost)
  const surfaces = each(value?.surfaces, 2, (pair) =>
    (isName(pair?.input, longest) && isName(pair.output, longest) ? { input: pair.input, output: pair.output } : undefined), lost)
  if (!assignments || !surfaces) return undefined
  const { list, here, macros } = parseKnobs(value.knobs)
  const knobs = list.filter(({ input }) => isName(input, longest)).map(({ input, channel, number, mode }) => ({ input, channel, number, mode }))
  return assignments.length || surfaces.length || knobs.length || here || macros ? { assignments, surfaces, knobs: { list: knobs, here, macros } } : undefined
}

// The limits of `read_groove` in app/groove_library.blood.
const grooves = (value, lost) => each(value, MAX_LIST, (item) => {
  const { name, beats, steps, hits } = item ?? {}
  const good = isName(name, 64) && between(beats, 0.5, 256) && [2, 4].includes(steps) && Array.isArray(hits) && hits.length > 0 && hits.length <= 1024
    && hits.every((hit) => between(hit?.beat, 0, beats) && hit.beat < beats && between(hit.strength, 0, 1))
  return good ? { name, beats, steps, hits: hits.map(({ beat, strength }) => ({ beat, strength })) } : undefined
}, lost)

const keyNames = (value, lost) => each(value, MAX_LIST, (item) =>
  (isName(item?.name, 64) && isText(item.text, MAX_TEXT) ? { name: item.name, text: item.text } : undefined), lost)

/**
 * The parts to tick. `values` has what is in one: how to call it and what gives it back checked. Nothing else gets into a file or
 * out of one. A part `adds` when its lists join those here and only take the place of the same name.
 */
export const PARTS = [
  { id: 'keys', name: 'Shortcuts', values: { shortcuts: ['the keys', (value) => (isText(value, MAX_TEXT) ? value : undefined)] } },
  { id: 'look', name: 'Colours, size and language', values: {
    theme: ['the theme', oneOf(THEMES)], ownTheme: ['your own colours', (value) => (value === '' || isOwnTheme(value) ? value : undefined)],
    trackColours: ['the track colours', oneOf(TRACK_SETS)],
    size: ['the size', oneOf(SIZES)], motion: ['movement', oneOf(MOTION)], language: ['the language', oneOf(LANGUAGES.map(({ code }) => code))],
    notes: ['the names of notes', oneOf(NOTE_CHOICES)],
    trackHues: ['the colours of kinds of tracks', (value) => (Number.isSafeInteger(value) && value >= 0 && value < 4 * 12 ** 10 ? value : undefined)],
  } },
  { id: 'work', name: 'Heights of the editors, ruler and explanations', values: {
    stripPartsOpen: ['open parts of the channel strip', (value) => Number.isInteger(value) && value >= 0 && value <= 63 ? value : undefined],
    notesHeight: ['the height of the note editor', height], instrumentHeight: ['the height of instruments', height],
    carryLanes: ['automation that goes along', flag], explain: ['explanations', flag], explainBeside: ['help beside a control', flag], panelKeys: ['keys below an instrument', flag],
    ruler: ['the ruler', oneOf([0, 1, 2])],
  } },
  { id: 'favourites', name: 'Favourite sounds and plugins', values: { sounds: ['favourite sounds', (value) => favourites(value)], pluginTags: ['favourite plugins', pluginTags] } },
  { id: 'record', name: 'Metronome and count-in', values: { clicks: ['the metronome', clicks] } },
  { id: 'guard', name: 'Guard against loud noise', values: { loudGuard: ['whether loud noise fades out', flag] } },
  { id: 'controllers', name: 'Controllers', values: { controllers: ['assignments', controllers], midiFingers: ['fingers of a keyboard', oneOf([0, 1, 2])] } },
  { id: 'grooves', name: 'Grooves', adds: true, values: { grooves: ['a groove', grooves] } },
  { id: 'keyNames', name: 'Names of keys', adds: true, values: { keyNames: ['a list', keyNames] } },
]

/** The usable values of a part. `left` is told by name what is not. */
export function clean(part, values, left) {
  const kept = {}
  for (const [key, value] of Object.entries(values)) {
    const known = Object.hasOwn(part.values, key) && part.values[key]
    if (!known) {
      left(`${part.name}: something that this version does not know`)
      continue
    }
    const read = known[1](value, (lost) => left(`${part.name}: ${known[0]}${lost > 1 ? `, ${lost} times` : ''}`))
    if (read === undefined) left(`${part.name}: ${known[0]}`)
    else if (!Array.isArray(read) || read.length) kept[key] = read
  }
  return kept
}

/** The CRC-32 of a file. */
export async function crcOf(blob) {
  let crc = 0xffffffff
  for (let at = 0; at < blob.size; at += PIECE) crc = crcUpdate(crc, new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer()))
  return (crc ^ 0xffffffff) >>> 0
}

/** Writes the file. `values` are those of `collectSettings`, `sounds` a file of sounds or null, `templates` rows of `{ name, file }`. */
export async function writeSettings({ values, sounds, templates, now = Date.now() }) {
  const pieces = []
  const sums = []
  async function add(name, file) {
    pieces.push(header(name, file.size, now), file, new Uint8Array(padded(file.size) - file.size))
    sums.push(await crcOf(file))
  }
  const json = (name, value) => add(name, new Blob([JSON.stringify(value)]))
  await json(HEAD, { format: FORMAT, made: now })
  await json(VALUES, PARTS.flatMap((part) => {
    const own = Object.fromEntries(Object.keys(part.values).filter((key) => values[key] !== undefined).map((key) => [key, values[key]]))
    const kept = clean(part, own, () => {})
    return Object.keys(kept).length ? [{ part: part.id, name: part.name, values: kept }] : []
  }))
  if (sounds) await add(SOUNDS, sounds)
  for (const [i, { name, file }] of templates.entries()) {
    await json(`templates/${i + 1}.json`, { name })
    await add(`templates/${i + 1}.bloodline`, file)
  }
  await json(END, sums)
  const file = new Blob([...pieces, new Uint8Array(1024)])
  if (file.size > MAX_FILE) throw Error('Your own sounds and templates are too large for one file. Save them with Back up all songs… instead.')
  return file
}

const DAMAGED = 'This file of settings is damaged or was cut off. Nothing was changed.'

/**
 * Reads what a file holds, without changing anything: `{ made, parts: [{ id, values }], sounds, templates: [{ name, file }],
 * left }`. `left` names what this version cannot use. Throws an Error to show for anything that is not whole.
 */
export async function readSettings(blob) {
  const foreign = Error('This file has no settings of Bloodline.')
  let entry = await tarEntry(blob, 0).catch(() => null)
  if (entry?.name !== HEAD) throw foreign
  if (blob.size > MAX_FILE) throw Error('This file of settings is too large.')
  const damaged = Error(DAMAGED)
  const files = new Map()
  const sums = []
  try {
    for (let at = 0; ; at = entry.next) {
      entry = await tarEntry(blob, at)
      // Without its end it was cut off.
      if (!entry || entry.file.size < entry.size || files.has(entry.name) || files.size > MAX_ENTRIES) throw damaged
      if (entry.name.endsWith('.json') && entry.size > MAX_JSON) throw damaged
      if (entry.name === END) break
      files.set(entry.name, entry.file)
      sums.push(await crcOf(entry.file))
    }
    if (!same(JSON.parse(await entry.file.text()), sums)) throw damaged
  } catch {
    throw damaged
  }
  const json = async (name) => {
    try {
      return JSON.parse(await files.get(name).text())
    } catch {
      throw damaged
    }
  }
  const head = await json(HEAD)
  if (whole(head?.format, FORMAT + 1, 1e6)) throw Error('This file of settings was made by a newer version of Bloodline. Update Bloodline first.')
  if (head?.format !== FORMAT) throw damaged
  const left = []
  const leave = (what) => {
    const text = String(what).replace(/[\p{Cc}\p{Cf}]/gu, ' ').slice(0, 120)
    if (left.length < MAX_LEFT && !left.includes(text)) left.push(text)
  }
  const list = await json(VALUES)
  if (!Array.isArray(list)) throw damaged
  const parts = []
  for (const row of list.slice(0, 100)) {
    const part = PARTS.find(({ id }) => id === row?.part)
    if (!part) {
      leave(isName(row?.name, 1000) ? row.name : 'something without a name')
      continue
    }
    if (parts.some(({ id }) => id === part.id) || !row.values || typeof row.values !== 'object') throw damaged
    const values = clean(part, row.values, leave)
    if (Object.keys(values).length) parts.push({ id: part.id, values })
  }
  const templates = []
  for (const name of files.keys()) {
    if ([HEAD, VALUES, SOUNDS].includes(name)) continue
    const [, number, kind] = name.match(/^templates\/(\d{1,4})\.(json|bloodline)$/) ?? []
    if (!kind) leave(`“${name}”`)
    if (kind !== 'bloodline') continue
    const row = files.has(`templates/${number}.json`) ? await json(`templates/${number}.json`) : null
    templates.push({ name: isName(row?.name, 1000) ? row.name.slice(0, 200) : 'Untitled', file: files.get(name) })
  }
  return { made: Number.isFinite(head.made) ? head.made : 0, parts, sounds: files.get(SOUNDS) ?? null, templates, left }
}

const THEME_NAMES = { light: 'Light', dark: 'Dark', contrast: 'High contrast', computer: 'The theme of the computer' }

const RULERS = ['bars', 'time', 'bars and time']
const CLICKS = ['Click', 'Wood', 'Beep']
const BETWEEN = ['', 'eighths', 'triplets', 'sixteenths']
const CLICK_TIMES = ['', 'while recording', 'count-in only']
const some = (words) => words.filter(Boolean).join(', ')
// The app takes 0 for the height it chooses itself.
const high = (name, value) => value !== undefined && `${name} ${value ? `${Math.round(value)} high` : 'at the usual height'}`
const onOff = (name, value) => value !== undefined && `${name} ${value ? 'on' : 'off'}`

/** What a part holds, in a few words. Empty if there is nothing in it. */
export function tells(id, values) {
  if (id === 'keys' && values.shortcuts) {
    const lines = values.shortcuts.split('\n').filter((line) => line && line !== '!playing')
    const own = lines.filter((line) => !line.startsWith('!')).length
    const chains = lines.filter((line) => line.startsWith('!chain\t')).length
    return [lines.some((line) => line.startsWith('!set')) && 'The keys of a program', own && `${count(own, 'command')} with other keys`, chains && count(chains, 'chain')].filter(Boolean).join(', ')
  }
  if (id === 'look') {
    return some([values.ownTheme ? 'Your own colours' : THEME_NAMES[values.theme], values.size && `${values.size}%`,
      { less: 'less motion', full: 'full motion' }[values.motion], LANGUAGES.find(({ code }) => code === values.language)?.name])
  }
  if (id === 'work') {
    const { notesHeight, instrumentHeight, ruler, explain, explainBeside, carryLanes, panelKeys } = values
    return some([values.stripPartsOpen !== undefined && 'channel strip parts', high('notes', notesHeight), high('instruments', instrumentHeight),
      RULERS[ruler] && `ruler with ${RULERS[ruler]}`, onOff('explanations', explain), onOff('help beside a control', explainBeside), onOff('automation with clips', carryLanes), onOff('keys below an instrument', panelKeys)])
  }
  if (id === 'record' && values.clicks) {
    const { level, sound, parts, time } = values.clicks
    return some([`${CLICKS[sound]} at ${`${Math.round(level)}`.replace('-', '−')} dB`, BETWEEN[parts - 1], CLICK_TIMES[time]])
  }
  if (id === 'guard') return some([onOff('fading out', values.loudGuard)])
  if (id === 'favourites') return [values.sounds?.starts?.length && count(values.sounds.starts.length, 'device default'), values.sounds?.stars.length && count(values.sounds.stars.length, 'sound'), values.pluginTags?.entries.length && count(values.pluginTags.entries.length, 'plugin')].filter(Boolean).join(', ')
  if (id === 'controllers') {
    const { assignments = [], surfaces = [], knobs } = values.controllers ?? {}
    const names = new Set([...assignments, ...surfaces, ...(knobs?.list ?? [])].map(({ input }) => input))
    return [assignments.length && count(assignments.length, 'assignment'), names.size && `for ${[...names].slice(0, 4).join(', ')}`].filter(Boolean).join(' ')
  }
  const rows = values.grooves ?? values.keyNames
  return rows ? rows.slice(0, 6).map(({ name }) => name).join(', ') + (rows.length > 6 ? ` and ${rows.length - 6} more` : '') : ''
}

// Whether a person made something in this part, which would be gone.
function made(id, here) {
  if (id === 'keys') return !!here.shortcuts
  if (id === 'look') return !!here.ownTheme && !READY_OWN_KEYS.includes(here.ownTheme)
  if (id === 'favourites') return !!(here.sounds?.starts?.length || here.sounds?.stars.length || here.pluginTags?.entries.length)
  return id === 'controllers' && !!here.controllers
}

/**
 * What to show of the parts of a file beside `here`, the values of `collectSettings`: `{ id, name, now, comes, replaces, ticked, equal }`.
 * `now` is what is here and `comes` what is in the file. `replaces` says what of a person's own would be gone, and that is not ticked.
 */
export function compare(parts, here) {
  return parts.map(({ id, values }) => {
    const part = PARTS.find((one) => one.id === id)
    // A theme puts own colours away.
    const touched = [...new Set([...Object.keys(values), ...(values.theme ? ['ownTheme'] : [])])]
    const mine = clean(part, Object.fromEntries(touched.filter((key) => here[key] !== undefined).map((key) => [key, here[key]])), () => {})
    const about = { id, name: part.name, now: tells(id, mine), comes: tells(id, values) }
    if (part.adds) {
      const [rows, old = []] = [values[id], mine[id]]
      const others = rows.filter((row) => !old.some((one) => same(one, row)))
      const lost = others.filter(({ name }) => old.some((one) => one.name === name)).map(({ name }) => name)
      return { ...about, equal: !others.length, ticked: others.length > 0 && !lost.length, replaces: lost.length ? `Replaces ${quoted(lost.slice(0, 6))}${lost.length > 6 ? ` and ${lost.length - 6} more` : ''} here. The others are added.` : '' }
    }
    const equal = Object.keys(values).every((key) => same(mine[key], values[key]))
    const own = !equal && made(id, mine)
    return { ...about, equal, ticked: !equal && !own, replaces: own ? 'Replaces what you made here.' : '' }
  })
}

export function saved(storage, key) {
  try {
    return JSON.parse(storage.getItem(key) ?? undefined)
  } catch {
    return undefined
  }
}

function sounds(text) {
  try {
    return favourites(JSON.parse(text))
  } catch {
    return undefined
  }
}

/** What there is to take along, by name. Only what is named here ever goes into a file. */
export function collectSettings({ settings, storage, controls }) {
  const get = (...names) => Object.fromEntries(names.map((name) => [name, settings.get(name)]))
  const marks = sounds(settings.get('sounds'))
  return {
    ...get('stripPartsOpen', 'notesHeight', 'instrumentHeight', 'carryLanes', 'explain', 'explainBeside', 'panelKeys', 'ruler', 'clicks'),
    shortcuts: settings.get('shortcuts') || undefined,
    theme: settings.get('theme') ?? 'light',
    ownTheme: settings.get('ownTheme') ?? '',
    trackColours: settings.get('trackColours') ?? 'usual',
    size: settings.get('size') ?? 100,
    motion: settings.get('motion') ?? 'computer',
    language: settings.get('language') ?? 0,
    notes: settings.get('notes') ?? 1,
    trackHues: settings.get('trackHues'),
    sounds: marks?.stars.length || marks?.used.length || marks?.starts?.length ? marks : undefined,
    pluginTags: settings.get('pluginTags')?.entries?.length ? settings.get('pluginTags') : undefined,
    controllers: controls.takeAlong(),
    midiFingers: settings.get('midiFingers') || undefined,
    loudGuard: settings.get('loudGuard') !== false,
    grooves: saved(storage, GROOVES),
    keyNames: saved(storage, KEY_NAMES),
  }
}

/** The commands whose keys in a file cannot be used by the app `x`. */
export const lostKeys = (x, handle, text) => decode(lend(x, [encode(text)], (from, size) => pull(x, Uint8Array, (ptr, n) => x.app_settings_keys(handle, from, size, ptr, n)))).split('\n').filter(Boolean)

/**
 * Takes parts of a file in place of what is here, and stores them. `host` has what `collectSettings` needs, the app as `x` and
 * `handle`, `appearance`, and `useLanguage(code)`, `useNotes(code)`, `usePluginTags(tags)`, `useFingers(mode)`, `useGuard(on)` and `listenForKeys()`. Returns what went wrong, as sentences.
 */
export function bringSettings(parts, host) {
  const { settings, storage, x, handle, appearance, controls } = host
  const problems = []
  const give = (name, text) => lend(x, [encode(text)], (ptr, n) => x[name](handle, ptr, n))
  const read = (name) => decode(pull(x, Uint8Array, (ptr, n) => x[name](handle, ptr, n)))
  // Each says whether it could be used; what stands in the settings is always what the app took.
  const take = {
    shortcuts(text) {
      if (!give('app_set_key_changes', text)) return false
      settings.set('shortcuts', read('app_key_changes'))
      host.listenForKeys()
    },
    theme: (name) => appearance.useTheme(THEMES.indexOf(name)),
    ownTheme(text) {
      if (READY_OWN_KEYS.includes(text)) appearance.useTheme(THEMES.length + READY_OWN_KEYS.indexOf(text))
      else return appearance.setOwnTheme(text)
    },
    trackColours: (name) => appearance.useTrackColours(TRACK_SETS.indexOf(name)),
    size: (percent) => appearance.useSize(percent),
    motion: (name) => appearance.useMotion(MOTION.indexOf(name)),
    language: (code) => host.useLanguage(code),
    notes: (code) => host.useNotes(code),
    trackHues: (code) => void settings.set('trackHues', x.app_track_hues(handle, code)),
    stripPartsOpen: (value) => void settings.set('stripPartsOpen', x.app_strip_parts_open(handle, value)),
    notesHeight: (value) => void settings.set('notesHeight', x.app_notes_height(handle, value)),
    instrumentHeight: (value) => void settings.set('instrumentHeight', x.app_instrument_height(handle, value)),
    carryLanes: (on) => void settings.set('carryLanes', !!x.app_carry(handle, on ? 1 : 0)),
    explain: (on) => void settings.set('explain', !!x.app_explain(handle, on ? 1 : 0)),
    explainBeside: (on) => void settings.set('explainBeside', !!x.app_explain_beside(handle, on ? 1 : 0)),
    panelKeys: (on) => void settings.set('panelKeys', !!x.app_panel_keys(handle, on ? 1 : 0)),
    ruler: (mode) => void settings.set('ruler', x.app_ruler_mode(handle, mode)),
    sounds(marks) {
      if (!give('app_sound_marks_load', JSON.stringify(marks))) return false
      settings.set('sounds', read('app_sound_marks'))
    },
    pluginTags(tags) {
      if (!host.usePluginTags(tags)) return false
      settings.set('pluginTags', tags)
    },
    clicks({ level, sound, parts: beats, time }) {
      if (!x.app_use_clicks(handle, level, sound, beats, time)) return false
      settings.set('clicks', { level, sound, parts: beats, time })
    },
    controllers: (value) => void controls.bring(value),
    midiFingers: (mode) => host.useFingers(mode),
    loudGuard: (on) => host.useGuard(on),
    grooves: (rows) => join(GROOVES, rows),
    keyNames: (rows) => join(KEY_NAMES, rows),
  }
  function join(key, rows) {
    const old = saved(storage, key)
    const names = new Set(rows.map(({ name }) => name))
    storage.setItem(key, JSON.stringify([...rows, ...(Array.isArray(old) ? old : []).filter((row) => row && !names.has(row.name))]))
  }
  for (const { id, values } of parts) {
    const part = PARTS.find((one) => one.id === id)
    // In the order of the table: a theme puts own colours away, which come after it.
    for (const [key, [name]] of Object.entries(part.values)) {
      if (!Object.hasOwn(values, key)) continue
      try {
        if (take[key](values[key]) === false) problems.push(`${part.name}: ${name} could not be used.`)
      } catch (error) {
        if (error instanceof WebAssembly.RuntimeError) throw error
        problems.push(`${part.name}: ${name} could not be stored.`)
      }
    }
  }
  return problems
}
