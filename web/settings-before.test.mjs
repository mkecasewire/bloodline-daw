import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createAppearance } from './appearance.js'
import { createControls } from './controls.js'
import { openLanguage } from './i18n.js'
import { setNoteNames, shownNote } from './note-names.js'
import { createWayBack, dayOf } from './settings-before.js'
import { openSettings } from './settings.js'
import { collectSettings } from './settings-file.js'
import { instantiate, lend } from './wasm.js'

const app = readFile(new URL('../dist/app.wasm', import.meta.url)).then((bytes) => new WebAssembly.Module(bytes))
const groove = (name, beats = 4) => ({ name, beats, steps: 4, hits: [{ beat: 0, strength: 1 }] })

/** A browser with the app, own templates and own sounds, all in memory. */
async function computer(t, kept = {}, lists = {}) {
  const x = instantiate(await app)
  const handle = x.open_surface(1280, 720, 0)
  t.after(() => x.close_surface(handle))
  const disk = new Map(Object.entries(lists).map(([key, value]) => [key, JSON.stringify(value)]))
  const storage = { getItem: (key) => disk.get(key) ?? null, setItem: (key, value) => void disk.set(key, value), removeItem: (key) => disk.delete(key) }
  storage.setItem('bloodline-settings', JSON.stringify(kept))
  const settings = openSettings(() => storage)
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
  const at = { host, disk, settings, storage, copies: new Map(), offered: null, clock: 1000, templates: [{ id: 1, name: 'Mine', every: false, text: 'a' }], sounds: [{ id: 1, name: 'Bass' }] }
  let next = 1
  const store = {
    add: async (copy) => (at.copies.set(next, structuredClone(copy)), next++),
    put: async (id, copy) => void at.copies.set(id, structuredClone(copy)),
    remove: async (id) => void at.copies.delete(id),
    get: async (id) => structuredClone(at.copies.get(id)),
    ids: async () => [...at.copies.keys()],
  }
  const ids = (list) => Math.max(0, ...list.map(({ id }) => id)) + 1
  at.way = createWayBack({
    host: () => host, store, now: () => ++at.clock, changed: (kept) => (at.offered = kept),
    templates: {
      rows: async () => at.templates,
      file: async (id) => new Blob([at.templates.find((one) => one.id === id).text]),
      remove: async (id) => void (at.templates = at.templates.filter((one) => one.id !== id)),
      async bringAll(files, added) {
        for (const { name } of files) {
          at.templates = [...at.templates, { id: ids(at.templates), name, every: false, text: name }]
          added.push(name)
        }
        return []
      },
    },
    sounds: {
      list: async () => at.sounds,
      remove: async (gone) => !!(at.sounds = at.sounds.filter(({ id }) => !gone.includes(id))),
    },
  })
  at.own = (...names) => ({ add: async () => (at.sounds = [...at.sounds, ...names.map((name, i) => ({ id: ids(at.sounds) + i, name }))]).length })
  at.names = () => [at.templates.map(({ name }) => name), at.sounds.map(({ name }) => name)]
  at.back = async () => at.way.back((await at.way.look()).id)
  /** All that is stored but not chosen anew by hand, as it would be read after a reload. */
  at.all = () => ({ ...Object.fromEntries(disk), 'bloodline-settings': JSON.parse(disk.get('bloodline-settings')) })
  return at
}

const file = [
  { id: 'keys', values: { shortcuts: 'Split clips\tCtrl+Shift+Y' } },
  { id: 'look', values: { theme: 'dark', ownTheme: '', trackColours: 'apart', size: 120, language: 6, notes: 5 } },
  { id: 'work', values: { notesHeight: 333, ruler: 1 } },
  { id: 'favourites', values: { sounds: { stars: [5], used: [3] }, pluginTags: { entries: [{ id: 'ABC', tags: '', star: true, hidden: false }], recent: [] } } },
  { id: 'record', values: { clicks: { level: -9, sound: 1, parts: 2, time: 1 } } },
  { id: 'guard', values: { loudGuard: false } },
  { id: 'controllers', values: { controllers: { assignments: [{ input: 'Pads', channel: 0, type: 'note', number: 1, parameter: 'pad.play', mode: 'button' }], surfaces: [], knobs: { list: [], here: true, macros: false } }, midiFingers: 1 } },
  { id: 'grooves', values: { grooves: [groove('Swing', 2), groove('New')] } },
  { id: 'keyNames', values: { keyNames: [{ name: 'Drums', text: '36 Kick' }] } },
]
const mine = {
  shortcuts: 'Split clips\tCtrl+Shift+U', theme: 'contrast', ownTheme: 'warm-dark', size: 90, notesHeight: 250, companionKey: 'stays',
  sounds: JSON.stringify({ stars: [9, 1e15 + 7], used: [1e15 + 7] }),
  controllers: { assignments: [{ input: 'port-7f', channel: 3, type: 'cc', number: 7, parameter: 'master.gain', mode: 'absolute' }], surfaces: [], knobs: { list: [], here: false, macros: true }, names: {} },
}

test('going back also turns on what was never chosen: the usual track colours and the guard', async (t) => {
  const at = await computer(t)
  const heard = []
  at.host.useGuard = (on) => heard.push(on)
  await at.way.bring(file, [], null)
  assert.equal(at.host.appearance.trackColours(), 1)
  await at.back()
  assert.equal(at.host.appearance.trackColours(), 0)
  assert.deepEqual(heard, [false, true])
})

test('in and back: everything is as before, also what had never been chosen', async (t) => {
  for (const [kept, lists] of [[mine, { 'bloodline-grooves': [groove('Old'), groove('Swing')] }], [{}, {}]]) {
    const at = await computer(t, kept, lists)
    const before = at.all()
    const names = at.names()
    assert.deepEqual(await at.way.bring(file, [{ name: 'Band' }], at.own('Lead')), [])
    assert.equal(at.offered, true)
    assert.equal(at.settings.get('theme'), 'dark')
    assert.deepEqual(at.names(), [['Mine', 'Band'], ['Bass', 'Lead']])
    const { rows, left } = await at.way.look()
    assert.deepEqual(left, [])
    assert.deepEqual(rows.map(({ id }) => id), [...file.map(({ id }) => id), 'sounds', 'templates'])
    const [keys, look] = rows
    assert.equal(keys.now, '1 command with other keys')
    assert.match(look.now, /^Dark, 120%/)
    assert.match(look.comes, kept.theme ? /^Your own colours, 90%/ : /^Light, 100%/)
    assert.equal(shownNote('B'), 'H')
    assert.match(await at.back(), /^Everything is as it was on [^.]*\.$/)
    assert.equal(shownNote('B'), 'B')
    assert.deepEqual(at.all(), before)
    assert.deepEqual(at.names(), names)
    assert.deepEqual([at.offered, await at.way.look()], [false, null])
    // The app has it too: its keys, and the height of the notes.
    assert.equal(at.host.x.app_key_changes(at.host.handle, 0, 0), (kept.shortcuts ?? '').length)
    if (kept.notesHeight) assert.equal(at.host.x.app_notes_height(at.host.handle, -1), 250)
  }
})

test('without room for the present settings nothing is brought in, and it says why', async (t) => {
  const at = await computer(t, mine)
  const before = at.all()
  at.copies.set = () => { throw new DOMException('full', 'QuotaExceededError') }
  await assert.rejects(at.way.bring(file, [{ name: 'Band' }], at.own('Lead')), /^Error: Nothing was brought in\..*no storage space left/)
  assert.deepEqual([at.all(), at.names()], [before, [['Mine'], ['Bass']]])
})

test('after two files the way goes back one file at a time, to the very first', async (t) => {
  const at = await computer(t, { theme: 'contrast' })
  await at.way.bring([{ id: 'look', values: { theme: 'dark' } }], [{ name: 'Band' }], null)
  at.host.appearance.useSize(110)
  await at.way.bring([{ id: 'look', values: { theme: 'light', size: 150 } }], [], null)
  assert.match(await at.back(), /Go back once more to have it as on/)
  assert.deepEqual([at.settings.get('theme'), at.settings.get('size'), at.names()[0]], ['dark', 110, ['Mine', 'Band']])
  await at.back()
  assert.deepEqual([at.settings.get('theme'), at.settings.get('size'), at.names()[0]], ['contrast', undefined, ['Mine']])
})

test('what a person made or changed since the file came stays, and other settings do', async (t) => {
  const at = await computer(t, {}, { 'bloodline-grooves': [groove('Swing'), groove('Old')] })
  await at.way.bring(file.filter(({ id }) => id === 'grooves'), [{ name: 'Band' }, { name: 'Loop' }], at.own('Lead', 'Pad'))
  at.settings.set('size', 130)
  at.storage.setItem('bloodline-grooves', JSON.stringify([groove('Own'), groove('New', 8), groove('Swing', 2), groove('Old', 3)]))
  at.templates.find(({ name }) => name === 'Band').text = 'worked on'
  at.sounds = [...at.sounds.map((one) => (one.name === 'Pad' ? { ...one, name: 'My pad' } : one)), { id: 9, name: 'Since' }]
  assert.match((await at.way.look()).rows.at(-1).replaces, /“Band”, “My pad”/)
  await at.back()
  assert.deepEqual(JSON.parse(at.disk.get('bloodline-grooves')), [groove('Swing'), groove('Old', 3), groove('Own'), groove('New', 8)])
  assert.deepEqual(at.names(), [['Mine', 'Band'], ['Bass', 'My pad', 'Since']])
  assert.equal(at.settings.get('size'), 130)
})

test('a stored copy is not trusted, and one that could not be put back whole is kept', async (t) => {
  const at = await computer(t, { theme: 'dark', size: 120 })
  await at.way.bring([{ id: 'look', values: { size: 90 } }], [], null)
  const [id] = at.copies.keys()
  Object.assign(at.copies.get(id).parts[0].values, { theme: 'neon', companionKey: 'x' })
  for (const [i, odd] of [null, {}, { format: 1, made: 1, parts: [{ id: 'songs', values: {} }] }, { format: 1, made: 1, parts: [{ id: 'grooves', values: { was: 3, brought: [] } }] }].entries()) at.copies.set(id + 1 + i, odd)
  assert.deepEqual((await at.way.look()).left, ['Colours, size and language: the theme'])
  const write = at.host.storage.setItem
  at.host.storage.setItem = () => { throw new DOMException('full', 'QuotaExceededError') }
  assert.match(await at.back(), /still kept/)
  at.host.storage.setItem = write
  assert.match(await at.back(), /^Everything/)
  assert.deepEqual([at.settings.get('theme'), at.settings.get('size'), at.settings.get('companionKey')], ['dark', 120, undefined])
  assert.equal(collectSettings(at.host).size, 120)
})

test('going back brings the first chains of commands back, whose keys must not run the imported ones', async (t) => {
  const at = await computer(t, { shortcuts: 'Chain: Keep a silent copy of the track\tCtrl+Shift+U' })
  const chains = () => at.host.x.app_key_changes(at.host.handle, 0, 0)
  const before = at.settings.get('shortcuts').length
  await at.way.bring([{ id: 'keys', values: { shortcuts: '!chains\n!chain\tKeep a silent copy of the track\tAdd return' } }], [], null)
  assert.match(at.settings.get('shortcuts'), /Add return/)
  await at.back()
  assert.equal(chains(), before)
  assert.equal(at.settings.get('shortcuts'), 'Chain: Keep a silent copy of the track\tCtrl+Shift+U')
})

test('only the day of today is called so', () => {
  const at = (day, hour) => new Date(2027, 0, day, hour).getTime(), now = at(2, 9)
  const day = new Date(now).toLocaleDateString()
  assert.deepEqual([dayOf(at(2, 1), now), dayOf(at(2, 23), now)], [`Today, ${day}`, `Today, ${day}`])
  assert.equal(dayOf(at(1, 23), now), new Date(at(1, 23)).toLocaleDateString())
})
