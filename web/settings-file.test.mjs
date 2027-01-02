import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createAppearance } from './appearance.js'
import { header, padded } from './backup.js'
import { createControls } from './controls.js'
import { LANGUAGES, openLanguage } from './i18n.js'
import { setNoteNames } from './note-names.js'
import { openSettings } from './settings.js'
import { bringSettings, collectSettings, compare, lostKeys, readSettings, writeSettings } from './settings-file.js'
import { instantiate, lend, pull } from './wasm.js'

const app = readFile(new URL('../dist/app.wasm', import.meta.url)).then((bytes) => new WebAssembly.Module(bytes))
const LAUNCHPAD = 'Launchpad X MIDI In'

/** A browser with the app, empty unless `kept` says what its settings hold. */
async function computer(t, kept = {}, lists = {}) {
  const x = instantiate(await app)
  const handle = x.open_surface(1280, 720, 0)
  t.after(() => x.close_surface(handle))
  const disk = new Map(Object.entries(lists).map(([key, value]) => [key, JSON.stringify(value)]))
  const storage = { getItem: (key) => disk.get(key) ?? null, setItem: (key, value) => void disk.set(key, value) }
  const settings = openSettings(() => storage)
  for (const [key, value] of Object.entries(kept)) settings.set(key, value)
  const controls = createControls({ settings, navigator: {}, gesture() {} })
  const language = openLanguage(settings)
  const appearance = createAppearance({ settings, root: { dataset: {}, style: { setProperty() {}, removeProperty() {} } }, media: () => ({ matches: false, addEventListener() {} }), onChange() {} })
  const host = {
    x, handle, settings, storage, controls, appearance, listenForKeys() {},
    useLanguage: (code) => language.set(code),
    useNotes: (code) => setNoteNames(settings, code),
    usePluginTags: (tags) => lend(x, [new TextEncoder().encode(JSON.stringify(tags))], (ptr, n) => x.app_use_plugin_tags(handle, ptr, n)),
    useFingers: (mode) => settings.set('midiFingers', mode),
    useGuard: (on) => settings.set('loudGuard', on),
  }
  const text = (name) => new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x[name](handle, ptr, n)))
  return { ...host, host, disk, text, all: () => collectSettings(host) }
}

const mine = {
  shortcuts: 'Split clips\tCtrl+Shift+Y\n!set live\n!playing',
  theme: 'dark', ownTheme: 'bloodline-theme-1:dark:101418:-5:ff8800:334455:60', trackColours: 'apart', size: 120, motion: 'less', language: 6, notes: 3, trackHues: 12345678901,
  notesHeight: 333, instrumentHeight: 222, carryLanes: false, explain: false, explainBeside: false, panelKeys: false, ruler: 1,
  sounds: JSON.stringify({ stars: [5, 1e15 + 7], used: [3, 1e15 + 7] }),
  pluginTags: { entries: [{ id: 'ABC', tags: 'warm', star: true, hidden: false }], recent: ['ABC'] },
  clicks: { level: -9, sound: 1, parts: 2, time: 1 },
  midiFingers: 1,
  loudGuard: false,
  controllers: {
    assignments: [
      { input: 'port-7f', channel: 0, type: 'note', number: 11, parameter: 'pad.cell.0.0', mode: 'button' },
      { input: 'port-7f', channel: 3, type: 'cc', number: 7, parameter: 'master.gain', mode: 'absolute' },
    ],
    surfaces: [{ input: 'port-in', output: 'port-out' }],
    knobs: { list: [{ input: 'port-7f', channel: 0, number: 21, mode: 'absolute' }], here: true, macros: false },
    names: { 'port-7f': LAUNCHPAD, 'port-in': 'Desk in', 'port-out': 'Desk out' },
  },
}
const secrets = {
  companionKey: 'key-of-the-companion', output: { id: 'out-1', name: 'speakers-of-this-room' }, backup: { last: 77001 },
  trackViews: { 1: [{ name: 'view-of-a-song' }] }, setList: [{ id: 3, note: 'note-of-a-show' }], setListPad: '["port-pad",144,60]',
  'midi-sync': { on: true, input: 'port-sync', outputs: [] }, standIns: [{ plugin: 'stand-in-x' }], ears: 12, midiKeyboard: true,
}
const groove = { name: 'My swing', beats: 4, steps: 4, hits: [{ beat: 0, strength: 1 }, { beat: 1.1, strength: 0.5 }] }
const lists = {
  'bloodline-grooves': [groove],
  'bloodline-key-names': [{ name: 'Drums', text: '36 Kick\n' }],
  'bloodline-input': { id: 'microphone-id', delays: { 'microphone-name': 0.02 } },
}
const template = { name: 'Band — 日本', file: new Blob(['a template']) }
const save = async (c, more = {}) => writeSettings({ values: c.all(), sounds: new Blob(['my sounds']), templates: [template], ...more })

/** A file with any entries, whole in itself. */
async function craft(entries) {
  const pieces = []
  const sums = []
  for (const [name, content] of entries) {
    const blob = new Blob([typeof content === 'string' ? content : JSON.stringify(content)])
    pieces.push(header(name, blob.size, 0), blob, new Uint8Array(padded(blob.size) - blob.size))
    let crc = 0xffffffff
    for (const byte of new Uint8Array(await blob.arrayBuffer())) {
      crc ^= byte
      for (let i = 0; i < 8; i++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
    }
    sums.push((crc ^ 0xffffffff) >>> 0)
  }
  const end = new Blob([JSON.stringify(sums)])
  return new Blob([...pieces, header('end.json', end.size, 0), end, new Uint8Array(padded(end.size) - end.size + 1024)])
}
const HEAD = ['bloodline-settings.json', { format: 1, made: 5 }]

test('settings are saved, emptied and brought in the same', async (t) => {
  const old = await computer(t, { ...mine, ...secrets }, lists)
  const file = await save(old)
  const found = await readSettings(file)
  assert.deepEqual(found.left, [])
  assert.equal(await found.sounds.text(), 'my sounds')
  assert.deepEqual([found.templates[0].name, await found.templates[0].file.text()], [template.name, 'a template'])

  const fresh = await computer(t)
  const rows = compare(found.parts, fresh.all())
  assert.deepEqual(rows.map(({ id }) => id), ['keys', 'look', 'work', 'favourites', 'record', 'guard', 'controllers', 'grooves', 'keyNames'])
  assert.ok(rows.every(({ ticked, equal }) => ticked && !equal))
  assert.ok(rows.every(({ replaces, comes }) => !replaces && comes))
  assert.deepEqual([rows[0].now, rows[1].now, rows[1].comes], ['', 'Light, 100%, English', 'Your own colours, 120%, less motion, ' + LANGUAGES.find(({ code }) => code === 6).name])
  assert.deepEqual(bringSettings(found.parts, fresh.host), [])
  assert.deepEqual(fresh.all(), old.all())
  assert.ok(compare(found.parts, fresh.all()).every(({ equal, ticked }) => equal && !ticked))
  // The app itself has them too, not only the storage.
  assert.equal(fresh.text('app_key_changes'), mine.shortcuts)
  assert.deepEqual([fresh.x.app_notes_height(fresh.handle, -1), fresh.x.app_ruler_mode(fresh.handle, 3), fresh.x.app_explain(fresh.handle, 2), fresh.x.app_explain_beside(fresh.handle, 2)], [333, 1, 0, 0])
  assert.deepEqual(JSON.parse(fresh.text('app_sound_marks')), { stars: [5], starts: [], used: [3] })
  // And after a reload.
  assert.deepEqual(openSettings(() => fresh.storage).get('clicks'), mine.clicks)
})

test('the track colours chosen before the kinds had colours are kept, here and from an older file', async (t) => {
  const old = await computer(t, { trackColours: 'apart' })
  const { parts, left } = await readSettings(await save(old))
  old.settings.set('trackHues', old.x.app_track_hues(old.handle, 12345678901))
  assert.deepEqual([old.appearance.trackColours(), old.all().trackColours, old.all().trackHues], [1, 'apart', 12345678901])
  const fresh = await computer(t, { trackHues: 12345678901 })
  assert.deepEqual([left, bringSettings(parts, fresh.host)], [[], []])
  assert.deepEqual([fresh.appearance.trackColours(), fresh.settings.get('trackHues')], [1, 12345678901])
})

test('no key of the companion, song, device or port is in the file', async (t) => {
  const text = await (await save(await computer(t, { ...mine, ...secrets }, lists))).text()
  for (const word of ['key-of-the-companion', 'speakers', '77001', 'view-of-a-song', 'note-of-a-show', 'port-', 'stand-in-x', 'microphone', 'companionKey', 'folder']) {
    assert.ok(!text.includes(word), word)
  }
  assert.ok(text.includes(LAUNCHPAD))
})

test('chains of commands go along with the keys and are counted apart', async (t) => {
  const shortcuts = 'Split clips\tCtrl+Shift+Y\n!chains\n!chain\tTidy\tQuantise\tSplit clips'
  const found = await readSettings(await save(await computer(t, { ...mine, shortcuts }, lists)))
  const rows = Object.fromEntries(compare(found.parts, (await computer(t, {}, {})).all()).map((row) => [row.id, row]))
  assert.equal(rows.keys.comes, '1 command with other keys, 1 chain')
})

test('a part that is not ticked stays, and what would be replaced is named', async (t) => {
  const found = await readSettings(await save(await computer(t, mine, lists)))
  const other = await computer(t, { ...mine, shortcuts: 'Split clips\tCtrl+Shift+U', size: 90, ownTheme: '' }, { 'bloodline-grooves': [{ ...groove, beats: 2 }, { ...groove, name: 'Other' }] })
  const before = other.all()
  const rows = Object.fromEntries(compare(found.parts, before).map((row) => [row.id, row]))
  assert.equal(rows.keys.ticked, false)
  assert.deepEqual([rows.keys.now, rows.keys.comes], ['1 command with other keys', 'The keys of a program, 1 command with other keys'])
  assert.match(rows.keys.replaces, /Replaces what you made here/)
  assert.deepEqual([rows.look.ticked, rows.controllers.equal], [true, true])
  assert.deepEqual([rows.grooves.ticked, rows.grooves.replaces], [false, 'Replaces “My swing” here. The others are added.'])
  assert.deepEqual(bringSettings(found.parts.filter(({ id }) => id === 'grooves'), other.host), [])
  assert.deepEqual(other.all(), { ...before, grooves: [groove, { ...groove, name: 'Other' }] })
})

test('any damage is found before anything is taken, wherever it is', async (t) => {
  const file = await save(await computer(t, { theme: 'dark' }), { sounds: null, templates: [] })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const good = await readSettings(file)
  for (let at = 0; at < bytes.length - 1024; at++) {
    const bad = bytes.slice()
    bad[at] ^= 0x15
    // Only what fills up a block does not matter.
    const read = await readSettings(new Blob([bad])).catch((error) => error)
    if (!(read instanceof Error)) assert.deepEqual(read, good)
    else assert.match(read.message, /^This file (of settings is damaged|has no settings)/)
  }
  // The list of sums at the end is the last thing that matters.
  const last = bytes.lastIndexOf(']'.charCodeAt(0))
  for (let end = 0; end <= last; end += 50) await assert.rejects(readSettings(new Blob([bytes.slice(0, end)])), /^Error: This file/)
})

test('foreign, huge and newer files are refused, and one with odd values gives only the good ones', async () => {
  for (const other of ['', '{}', 'PK\x03\x04'.repeat(500), '\0'.repeat(5000)]) await assert.rejects(readSettings(new Blob([other])), /has no settings/)
  await assert.rejects(readSettings(await craft([['bloodline-backup.json', { format: 1 }]])), /has no settings/)
  await assert.rejects(readSettings(await craft([['bloodline-settings.json', { format: 2 }], ['settings.json', []]])), /newer version/)
  await assert.rejects(readSettings(await craft([HEAD])), /damaged/)
  await assert.rejects(readSettings(await craft([HEAD, ['settings.json', '[']])), /damaged/)
  await assert.rejects(readSettings(await craft([HEAD, ['settings.json', []], ['settings.json', []]])), /damaged/)
  await assert.rejects(readSettings(await craft([HEAD, ['settings.json', ' '.repeat(9 * 1024 ** 2)]])), /damaged/)
  const real = await craft([HEAD, ['settings.json', []]])
  // As long as it says, without having so many bytes.
  const huge = { size: 3 * 1024 ** 3, slice: (from, to) => real.slice(from, to) }
  await assert.rejects(readSettings(huge), /too large/)

  const { parts, left } = await readSettings(await craft([HEAD, ['settings.json', [
    { part: 'moods', name: 'Moods\n\u202e', values: { a: 1 } },
    { part: 'look', values: { theme: 'neon', size: 110, glow: true, companionKey: 'x' } },
    { part: 'work', values: { notesHeight: -5, ruler: 9, explain: 'yes', __proto__: { a: 1 } } },
    { part: 'keys', values: { shortcuts: 'x'.repeat(70000) } },
    { part: 'favourites', values: { sounds: { stars: [1, -1, 0.5, 'a', 2 ** 60], used: [] }, pluginTags: { entries: [null], recent: [] } } },
    { part: 'record', values: { clicks: { level: null, sound: 0, parts: 1, time: 0 } } },
    { part: 'controllers', values: { controllers: { assignments: [{ input: 'Box', channel: 99, type: 'note', number: 1, parameter: 'play', mode: 'button' }, null], surfaces: [], knobs: 3 }, midiFingers: 7 } },
    { part: 'grooves', values: { grooves: [{ ...groove, hits: [{ beat: 9, strength: 1 }] }, groove] } },
    { part: 'keyNames', values: { keyNames: { length: 3 } } },
  ]], ['songs/1.bloodline', 'x']]))
  assert.deepEqual(parts, [
    { id: 'look', values: { size: 110 } },
    { id: 'favourites', values: { sounds: { stars: [1], used: [] } } },
    { id: 'grooves', values: { grooves: [groove] } },
  ])
  assert.ok(left.includes('Moods  ') && left.includes('“songs/1.bloodline”') && left.some((text) => /theme/.test(text)) && left.some((text) => /does not know/.test(text)))
})

test('the app names the shortcuts it does not have, and nothing traps on odd ones', async (t) => {
  const c = await computer(t)
  assert.deepEqual(lostKeys(c.x, c.handle, mine.shortcuts), [])
  assert.deepEqual(lostKeys(c.x, c.handle, 'Split clips\tCtrl+Shift+Y\nFly to the moon\tM\n!set ableton9\n\t\nSplit clips'), ['Fly to the moon', 'the keys of another program'])
  for (const text of ['', '\n', '\t\t\t', '!', '!set ', '\ud800', 'x'.repeat(65536)]) lostKeys(c.x, c.handle, text)
  assert.equal(c.x.app_settings_sounds(c.handle), -1)
  assert.equal(c.text('app_key_changes'), '')
})

test('a controller that came by its name works once one of that name is connected', async (t) => {
  const parts = (await readSettings(await save(await computer(t, mine, lists)))).parts.filter(({ id }) => id === 'controllers')
  const inputs = new Map()
  const access = { inputs, outputs: new Map(), onstatechange: null }
  const kept = new Map()
  const settings = { get: (key) => kept.get(key), set: (key, value) => kept.set(key, structuredClone(value)) }
  const asked = []
  const controls = createControls({ settings, navigator: { requestMIDIAccess: async () => access }, readSnapshot: () => 'M\t0.5\t0\t0\t0\t0\t120\t0\nG\t0\t0', gesture: (...args) => asked.push(args) })
  t.after(() => controls.close())
  controls.bring(parts[0].values.controllers)
  await controls.connect()
  const port = { id: 'other-id', name: LAUNCHPAD, state: 'connected', onmidimessage: null, close: async () => {} }
  inputs.set(port.id, port)
  access.onstatechange({ port })
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.deepEqual(kept.get('controllers').assignments.map(({ input }) => input), ['other-id', 'other-id'])
  assert.equal(kept.get('controllers').knobs.list[0].input, 'other-id')
  port.onmidimessage({ data: new Uint8Array([0x90, 11, 100]) })
  assert.deepEqual(asked[0], [4, 0, 0, 0])
  // The desk is not here, and what leaves again has names alone.
  assert.deepEqual(controls.takeAlong(), { ...parts[0].values.controllers, unknown: 0 })
})

test('a channel strip remembers all six switches and refuses invalid masks', async () => {
  for (const value of [0, 37, 63, -1, 64, 2.5, '4']) {
    const values = { stripPartsOpen: value }
    const { parts } = await readSettings(await craft([HEAD, ['settings.json', [{ part: 'work', values }]]]))
    assert.deepEqual(parts, Number.isInteger(value) && value >= 0 && value <= 63 ? [{ id: 'work', values }] : [])
  }
})
