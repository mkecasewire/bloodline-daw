import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { mainParts } from '../tools/main_parts.mjs'
import { openStore } from './store.js'
import { indexSong } from './song-search.js'
import { addsLittle, isDue, readBackup, readSong, writeBackup } from './backup.js'
import { pluginCopies } from './plugin-sounds.js'
import downloads from '../desktop/downloads.cjs'
import { alreadyHere, broughtSummary, downloaded, groups, readBackups, wantedSongs } from './move-songs.js'
import { writeSettings } from './settings-file.js'

const encode = (value) => new TextEncoder().encode(JSON.stringify(value))

/** Files in memory, as the browser would write them. */
function shelf(most = Infinity) {
  const files = []
  let aborted = 0
  const open = async () => {
    const parts = []
    return {
      most,
      put: async (data, position) => void parts.push({ position, data: new Blob([data]) }),
      close: async () => {
        parts.sort((a, b) => a.position - b.position)
        let end = 0
        for (const { position, data } of parts) {
          assert.equal(position, end)
          end += data.size
        }
        files.push(new Blob(parts.map(({ data }) => data)))
      },
      abort: async () => void aborted++,
    }
  }
  return { files, open, aborted: () => aborted }
}

function makeSongs(count, frames = 300) {
  const rows = []
  const whole = new Map()
  for (let id = 1; id <= count; id++) {
    const name = id === 2 ? 'Grüße — 日本 “2”' : `Song ${id}`
    const samples = new Map([[id, { rate: 48000, channels: [0, 1].map((c) => Float32Array.from({ length: frames + id }, (_, i) => Math.sin(i * id + c))) }]])
    rows.push({ id, name, changed: 1700000000000 + id, seconds: id, bytes: frames * 8 })
    whole.set(id, { json: encode({ version: 1, name }), samples, missing: 0 })
  }
  return { rows, read: async (id) => whole.get(id), whole }
}

const settings = { theme: 'dark', trackColours: 'apart', size: 110, motion: 'less', carryLanes: false, explain: false, notesHeight: 200, companionKey: 'secret', output: 'speaker', arrangement: {} }

test('all songs come back equal, with own sounds and only the settings that belong to the person', async () => {
  const { rows, read, whole } = makeSongs(3)
  const { files, open } = shelf()
  const result = await writeBackup({ songs: rows, read, sounds: new Blob(['sounds']), settings, open, now: 1800000000000 })
  assert.deepEqual(result, { files: 1, saved: 3, missing: 0, failed: [], versions: 0, lost: 0 })
  assert.ok(!(await files[0].text()).includes('secret'))
  const found = await readBackup(files[0])
  assert.deepEqual([found.made, found.complete, await found.sounds.text()], [1800000000000, true, 'sounds'])
  assert.deepEqual(found.settings, { theme: 'dark', trackColours: 'apart', size: 110, motion: 'less', carryLanes: false, explain: false, notesHeight: 200 })
  for (const [i, song] of found.songs.entries()) {
    assert.deepEqual([song.name, song.changed, song.seconds], [rows[i].name, rows[i].changed, rows[i].seconds])
    const { json, samples } = await readSong(song)
    assert.deepEqual({ json, samples }, { json: whole.get(i + 1).json, samples: whole.get(i + 1).samples })
  }
})

test('a backup with folders goes out and in, and one without them opens', async () => {
  const { rows, read } = makeSongs(80)
  const { files, open } = shelf()
  for (const [i, row] of rows.entries()) Object.assign(row, i % 4 && { folder: `Film ${i % 4}` }, i % 3 && { state: i % 3 })
  await writeBackup({ songs: rows, read, sounds: null, settings, open })
  await writeBackup({ songs: rows.map(({ folder, state, ...row }) => row), read, sounds: null, settings, open })
  const [now, before] = await Promise.all(files.map(readBackup))
  assert.deepEqual(now.songs.map((x) => [x.name, x.folder, x.state]), rows.map((x) => [x.name, x.folder, x.state]))
  assert.deepEqual([before.complete, before.songs.length, before.songs.some((x) => 'folder' in x || 'state' in x)], [true, 80, false])
})

test('tar can take a backup apart without this app', async (t) => {
  const { rows, read } = makeSongs(2)
  const { files, open } = shelf()
  await writeBackup({ songs: rows, read, sounds: null, settings: {}, open })
  const folder = mkdtempSync(join(tmpdir(), 'backup-'))
  t.after(() => rmSync(folder, { recursive: true }))
  writeFileSync(join(folder, 'a.tar'), new Uint8Array(await files[0].arrayBuffer()))
  const { error, status, stdout } = spawnSync('tar', ['-tf', 'a.tar'], { cwd: folder, encoding: 'utf8' })
  if (error) return t.skip('there is no tar')
  assert.equal(status, 0)
  assert.deepEqual(stdout.trim().split(/\r?\n/), ['bloodline-backup.json', 'settings.json', 'songs/1.json', 'songs/1.bloodline', 'songs/2.json', 'songs/2.bloodline', 'end.json'])
})

test('200 songs go into files of the size that works, and each file stands on its own', async () => {
  const { rows, read } = makeSongs(200)
  const { files, open } = shelf(100_000)
  const { files: count, saved } = await writeBackup({ songs: rows, read, sounds: null, settings: {}, open })
  assert.ok(count > 5 && count === files.length && saved === 200)
  assert.ok(files.every((file) => file.size <= 110_000))
  const found = await Promise.all(files.map(readBackup))
  assert.ok(found.every(({ complete, songs }) => complete && songs.length))
  assert.deepEqual(found.flatMap(({ songs }) => songs.map(({ name }) => name)), rows.map(({ name }) => name))
})

test('a backup that is stopped or runs out of space leaves no file, and a song that is gone is named', async () => {
  const { rows, read } = makeSongs(3)
  const stop = new AbortController()
  const first = shelf()
  await assert.rejects(writeBackup({ songs: rows, read, sounds: null, settings: {}, open: first.open, signal: stop.signal, progress: (i) => i === 1 && stop.abort() }), { name: 'AbortError' })
  assert.deepEqual([first.files.length, first.aborted()], [0, 1])
  const full = shelf()
  let puts = 0
  const open = async (n) => {
    const file = await full.open(n)
    return { ...file, put: async (...args) => { if (++puts > 12) throw new DOMException('full', 'QuotaExceededError'); await file.put(...args) } }
  }
  await assert.rejects(writeBackup({ songs: rows, read, sounds: null, settings: {}, open }), { name: 'QuotaExceededError' })
  assert.deepEqual([full.files.length, full.aborted()], [0, 1])
  const rest = shelf()
  const result = await writeBackup({ songs: rows, read: (id) => (id === 2 ? undefined : read(id)), sounds: null, settings: {}, open: rest.open })
  assert.deepEqual([result.saved, result.failed.length], [2, 1])
  assert.equal((await readBackup(rest.files[0])).songs.length, 2)
})

test('a file cut off anywhere gives the songs before the cut, or a plain error', async () => {
  const { rows, read, whole } = makeSongs(3)
  const { files: [file], open } = await (async () => {
    const made = shelf()
    await writeBackup({ songs: rows, read, sounds: null, settings: {}, open: made.open })
    return made
  })()
  let most = 0
  for (let size = 0; size < file.size - 1024; size += 97) {
    try {
      const { songs, complete } = await readBackup(file.slice(0, size))
      assert.ok(songs.length >= most && !complete || size > file.size - 2048)
      most = songs.length
      if (songs.length) assert.deepEqual((await readSong(songs.at(-1))).json, whole.get(songs.length).json)
    } catch (error) {
      assert.match(error.message, /backup/)
      assert.equal(most, 0)
    }
  }
  assert.equal(most, 3)
})

test('damaged bytes and hostile files are refused or cost only their song', async () => {
  const { rows, read } = makeSongs(3)
  const made = shelf()
  await writeBackup({ songs: rows, read, sounds: null, settings: {}, open: made.open })
  const good = new Uint8Array(await made.files[0].arrayBuffer())
  let kept = 0
  for (let at = 0; at < good.length; at += 211) {
    const bad = good.slice()
    bad[at] ^= 0x55
    let found
    try {
      found = await readBackup(new Blob([bad]))
    } catch (error) {
      assert.match(error.message, /backup/)
      continue
    }
    for (const song of found.songs) {
      const read = await readSong(song).catch((error) => assert.ok(error.message.length > 10))
      if (read) kept++
    }
  }
  assert.ok(kept > 100)
  for (const junk of [new Blob([]), new Blob(['x'.repeat(5000)]), new Blob([new Uint8Array(4096)])]) {
    await assert.rejects(readBackup(junk), /not a Bloodline backup/)
  }
})

/** Two songs. The first has three versions, which share recordings with it and with each other. */
function makeVersions() {
  const { rows, whole } = makeSongs(2)
  const tone = (n) => ({ rate: 48000, channels: [Float32Array.from({ length: 200 }, (_, i) => Math.sin(i * n))] })
  const sound = new Map([['a', whole.get(1).samples.get(1)], ['b', tone(2)], ['c', tone(3)]])
  whole.get(1).links = new Map([[1, 'a']])
  whole.get(2).links = new Map([[2, 'z']])
  const version = (time, name, links) => ({ time, name, json: encode({ version: 1, name: `at ${time}` }), links: new Map(links), bytes: 900 })
  // The id 1 is another recording in the last one, and what 4 is there is 3 in the one before.
  const versions = new Map([[1, [version(3000, '', [[1, 'a'], [3, 'b']]), version(2000, 'Grüße “2”', [[1, 'a']]), version(1000, '', [[1, 'c'], [4, 'b'], [5, 'lost']])]], [2, []]])
  const asked = []
  const history = {
    versions: async (id) => versions.get(id),
    audio: async (keys) => new Map([...keys].filter((key) => sound.has(key)).map((key) => { asked.push(key); return [key, sound.get(key)] })),
  }
  return { rows, read: async (id) => ({ ...whole.get(id) }), history, versions: versions.get(1), sound, asked }
}

test('earlier versions come back with their names, dates and sound, each recording once in the file', async () => {
  const { rows, read, history, versions, sound, asked } = makeVersions()
  const { files, open } = shelf()
  const result = await writeBackup({ songs: rows, read, history, sounds: null, settings: {}, open })
  assert.deepEqual(result, { files: 1, saved: 2, missing: 1, failed: [], versions: 3, lost: 0 })
  assert.deepEqual(asked, ['b', 'c'])
  const { complete, songs } = await readBackup(files[0])
  assert.deepEqual([complete, songs.map((song) => song.versions.length)], [true, [3, 0]])
  const places = [(await readSong(songs[0])).samples]
  for (const [i, version] of songs[0].versions.entries()) {
    const { json, samples } = await readSong(version)
    assert.deepEqual([version.time, version.name, json], [versions[i].time, versions[i].name, versions[i].json])
    for (const [id, place, other] of version.shared) samples.set(id, places[place].get(other))
    places.push(samples)
    for (const [id, key] of versions[i].links) assert.deepEqual(samples.get(id), sound.get(key), `${id} at ${i}`)
  }
})

test('without them the file is as before, and a Bloodline from before versions reads the songs of one with them', async () => {
  const { rows, read, history } = makeVersions()
  const [plain, full] = [shelf(), shelf()]
  await writeBackup({ songs: rows, read, sounds: null, settings: {}, open: plain.open, now: 1000 })
  await writeBackup({ songs: rows, read, history, sounds: null, settings: {}, open: full.open, now: 1000 })
  assert.ok((await readBackup(plain.files[0])).songs.every(({ versions }) => !versions.length))
  // What the reader before took: the first entry, its format, and the names of the songs.
  const text = Buffer.from(await full.files[0].arrayBuffer()).toString('latin1')
  assert.match(text, /^bloodline-backup\.json\0/)
  assert.ok(text.includes('{"format":1,'))
  assert.ok(text.includes('{"songs":2,"templates":0,"versions":3}'))
  assert.deepEqual(text.match(/songs\/\d+\.(json|bloodline)\0/g), ['songs/1.json\0', 'songs/1.bloodline\0', 'songs/2.json\0', 'songs/2.bloodline\0'])
})

test('a version that cannot be read costs only itself, and a cut off or damaged file keeps the ones before', async () => {
  const { rows, read, history } = makeVersions()
  const broken = { ...history, audio: async (keys) => { const all = [...keys]; if (all.includes('b')) throw Error('damaged'); return history.audio(all) } }
  const some = shelf()
  const result = await writeBackup({ songs: rows, read, history: broken, sounds: null, settings: {}, open: some.open })
  assert.deepEqual([result.saved, result.versions, result.lost], [2, 1, 2])
  assert.deepEqual((await readBackup(some.files[0])).songs[0].versions.map(({ time }) => time), [2000])

  const made = shelf()
  await writeBackup({ songs: rows, read, history, sounds: null, settings: {}, open: made.open })
  const good = new Uint8Array(await made.files[0].arrayBuffer())
  for (let size = 6000; size < good.length - 1024; size += 97) {
    const { complete, songs } = await readBackup(new Blob([good.slice(0, size)]))
    assert.ok(!complete || size > good.length - 2048)
    for (const { versions } of songs) for (const version of versions) await readSong(version)
  }
  for (let at = 0; at < good.length; at += 211) {
    const bad = good.slice()
    bad[at] ^= 0x55
    const found = await readBackup(new Blob([bad])).catch((error) => assert.match(error.message, /backup/))
    for (const song of found?.songs ?? []) for (const x of [song, ...song.versions]) await readSong(x).catch((error) => assert.ok(error.message.length > 10))
  }
  assert.deepEqual([addsLittle(9, 100), addsLittle(10, 100), addsLittle(0, 0)], [true, false, false])
})

test('a backup is offered two weeks after the last one, only after changes and unless it is switched off', () => {
  const day = 86_400_000
  const songs = [{ changed: 10 * day }]
  assert.equal(isDue({ last: 5 * day }, songs, 18 * day), false)
  assert.equal(isDue({ last: 5 * day }, songs, 19 * day), true)
  assert.equal(isDue({ last: 11 * day }, songs, 40 * day), false)
  assert.equal(isDue({ last: 5 * day, remind: false }, songs, 40 * day), false)
  assert.equal(isDue({ since: 1 * day }, songs, 15 * day), true)
  assert.equal(isDue({ since: 1 * day }, [], 15 * day), false)
})

test('portable plugin audio survives a backup only on the song that carries it', async () => {
  const { rows, read, whole } = makeSongs(2)
  const data = new Uint8Array(64)
  data.set(new TextEncoder().encode('fLaC'))
  const plugins = [{ key: 'a'.repeat(64), rate: 48000, frames: 48000, seconds: 1, bits: 24, scale: 'pow2', gain: 1, data }]
  whole.get(1).plugins = plugins
  const { files, open } = shelf()
  await writeBackup({ songs: rows, read, settings, open })
  const found = await readBackup(files[0])
  assert.deepEqual((await readSong(found.songs[0])).plugins, plugins)
  assert.equal((await readSong(found.songs[1])).plugins, undefined)
})

/** Backs up two songs. The open one has a plugin track for each of `sounds`, `[seconds, level]`, and there is room for `most` bytes. */
async function backUpWith(sounds, most) {
  const { rows, whole } = makeSongs(2)
  const packed = []
  const flac = {
    async compress({ rate, channels: [left] }) {
      packed.push(left.length / rate)
      if (left[0] > 0.8) throw Error('Packing failed.')
      const data = new Uint8Array(64)
      data.set(new TextEncoder().encode('fLaC'))
      return { bits: 24, scale: 'pow2', data }
    },
  }
  const tracks = { portableSounds: async () => sounds.map(([seconds, level], i) => ({ key: String(i).repeat(64), sound: { rate: 8000, seconds, channels: [0, 1].map(() => new Float32Array(8000 * seconds).fill(level)) } })) }
  const store = { song: () => 1, pluginSounds: async () => { throw Error('Cannot be read.') } }
  const copies = pluginCopies({ store, renders: {}, flac, show() {}, most, ask: async () => true })
  const { signal } = new AbortController()
  const plugins = await copies.backup(tracks, rows, signal)
  const { files, open } = shelf()
  const result = await writeBackup({ songs: rows, read: async (id) => ({ ...whole.get(id), plugins: plugins.files.get(id) }), settings, open, signal })
  const songs = await Promise.all((await readBackup(files[0])).songs.map(readSong))
  assert.deepEqual([result.saved, result.failed], [2, []])
  for (const [i, { samples }] of songs.entries()) assert.deepEqual(samples, whole.get(i + 1).samples)
  return { packed, note: plugins.note, keys: songs[0].plugins?.map(({ key }) => key[0]) }
}

test('a backup with more plugin sound than fits holds every song, and the tracks that fit', async () => {
  const { packed, note, keys } = await backUpWith([[2, 0.1], [5, 0.1], [1, 0.1]], 8000 * 8 * 3)
  assert.deepEqual(keys, ['0', '2'])
  // Nothing is packed only to be thrown away.
  assert.deepEqual(packed, [2, 1])
  assert.match(note, /too much.*“Song 1” \(1 of 3 tracks\)/)
})

test('plugin sound that cannot be packed or read leaves every song in the backup, and is told', async () => {
  const { note, keys } = await backUpWith([[1, 0.9], [1, 0.1]])
  assert.deepEqual(keys, ['1'])
  assert.match(note, /“Song 1” \(1 of 2 tracks: Packing failed\), “Grüße — 日本 “2”” \(Cannot be read\)/)
})

test('a copy asks with an estimate before it packs any plugin sound', async () => {
  const steps = []
  const sounds = [1, 2, 9].map((seconds, i) => ({ key: String(i).repeat(64), sound: { rate: 8000, seconds, channels: [0, 1].map(() => new Float32Array(8000 * seconds)) } }))
  const flac = { compress: async () => (steps.push('pack'), { bits: 24, scale: 'pow2', data: new Uint8Array(64) }) }
  const copy = (answer, now = sounds) => {
    let offered = sounds
    const tracks = { portableSounds: async () => offered }
    const ask = async (title, bytes, note, size) => (steps.push(bytes, size, note), (offered = now), answer)
    return pluginCopies({ store: {}, renders: {}, flac, show: (text) => steps.push(text), most: 8000 * 8 * 3, ask }).choose(tracks, 'Save a copy')
  }
  const left = '1 of 3 plugin tracks do not fit in one file, so their sound stays out.'
  const question = [100800, 'under 1 MB more, packed in about 1 second', left]
  assert.equal(await copy(null), null)
  assert.deepEqual(await copy(false), [])
  assert.deepEqual(steps.splice(0), [...question, ...question])
  assert.deepEqual((await copy(true)).map(({ key }) => key[0]), ['0', '1'])
  assert.deepEqual(steps.splice(0), [...question, 'pack', 'pack', left])
  // A knob in a plugin window was turned while the question was open.
  assert.deepEqual((await copy(true, [{ ...sounds[0], key: 'f'.repeat(64) }, sounds[1]])).map(({ key }) => key[0]), ['1'])
  assert.match(steps.at(-1), /2 of 3 plugin tracks changed meanwhile/)
})

test('move a multipart browser backup from Downloads twice and name missing files', async (t) => {
  const { rows, read, whole } = makeSongs(3)
  const { files, open } = shelf(1)
  const personalFile = await writeSettings({ templates: [], values: {
    shortcuts: 'play',
    keyNames: [{ name: 'Keys', text: 'Kick' }],
    grooves: [{ name: 'Swing', beats: 4, steps: 4, hits: [{ beat: 0, strength: 1 }] }],
  } })
  await writeBackup({ songs: rows, read, settings, personalFile, open })
  const folder = mkdtempSync(join(tmpdir(), 'downloads-'))
  t.after(() => rmSync(folder, { recursive: true }))
  writeFileSync(join(folder, 'private.txt'), 'unrelated')
  mkdtempSync(join(folder, 'subfolder'))
  for (const [i, file] of files.entries()) {
    const name = 'Test' + (i ? ' part ' + (i + 1) : '') + '.bloodbackup'
    writeFileSync(join(folder, name), new Uint8Array(await file.arrayBuffer()))
  }
  const handlers = {}
  downloads((key, work) => { handlers[key] = work }, folder)
  const sets = groups(await handlers.backups())
  assert.equal(sets.length, 1)
  assert.equal(sets[0].length, 3)
  await assert.rejects(handlers.backupPiece('private.txt', 0), /Unknown backup/)
  const chosen = await downloaded({ ask: (key, ...args) => handlers[key](...args) }, sets[0])
  const found = await readBackups([...chosen, ...chosen])
  assert.equal(found.note, '')
  assert.equal(found.songs.length, 3)
  assert.deepEqual(found.settings.parts.map(p => p.id), ['keys', 'grooves', 'keyNames'])
  const here = []
  for (let pass = 0; pass < 2; pass++) {
    const selected = found.songs.filter(song => !alreadyHere(here, song))
    for (const song of selected) {
      const expected = whole.get(rows.find(row => row.name === song.name).id)
      const { json, samples } = await readSong(song)
      assert.deepEqual(json, expected.json)
      assert.deepEqual(samples, expected.samples)
      here.push(song)
    }
  }
  assert.equal(here.length, 3)
  for (const n of [2, 3]) {
    const missing = 'Test part ' + n + '.bloodbackup'
    assert.ok((await readBackups(chosen.filter(file => file.name !== missing))).note.includes(missing))
  }
})

test('an empty Untitled does not hide a real Untitled, same backup twice doubles nothing, including identical rows', () => {
  const emptyHere = [{ id: 1, name: 'Untitled', seconds: 0, changed: 5000 }]
  const realUntitled = { name: 'Untitled', seconds: 42, changed: 1000 }
  const secondUntitled = { name: 'Untitled', seconds: 80, changed: 2000 }
  const { seconds } = indexSong({
    project: { bpm: 120, tracks: [{ id: 1, name: 'Keys' }], clips: [], cells: [{ track: 1, clip: { name: 'Verse', dur: 4 } }] },
    samples: [],
  })
  assert.equal(seconds, 0)
  const launcherOnly = { name: 'Untitled', seconds, changed: 8000 }

  // A new app with one empty "Untitled" still ticks both real "Untitled" songs.
  assert.equal(alreadyHere(emptyHere, realUntitled), undefined)
  assert.equal(alreadyHere(emptyHere, secondUntitled), undefined)
  // A launcher-only song also starts checked. A matching copy still counts.
  assert.equal(alreadyHere(emptyHere, launcherOnly), undefined)
  assert.equal(alreadyHere(emptyHere, { name: 'Untitled', seconds: 0, changed: 5000 })?.id, 1)

  // After bringing them once, bringing the same backup again matches each one and doubles nothing.
  const afterFirst = [...emptyHere, { id: 2, ...realUntitled }, { id: 3, ...secondUntitled }, { id: 4, ...launcherOnly }]
  assert.equal(alreadyHere(afterFirst, launcherOnly)?.id, 4)
  assert.equal(alreadyHere(afterFirst, realUntitled)?.id, 2)
  assert.equal(alreadyHere(afterFirst, secondUntitled)?.id, 3)

  // The date survives a move even if the app recalculates the length.
  assert.equal(alreadyHere(afterFirst, { name: 'Untitled', seconds: 45, changed: 1000 })?.id, 2)
  assert.equal(alreadyHere(afterFirst, { name: 'Untitled', seconds: 42, changed: 9999 }), undefined)
  assert.equal(alreadyHere(afterFirst, { name: 'Other', seconds: 42, changed: 1000 }), undefined)

  const local = [{ id: 2, ...realUntitled }]
  const backup = [realUntitled, { ...realUntitled }, { ...realUntitled, changed: 1500 }, { ...realUntitled, seconds: 42.005 }]
  const selected = () => {
    const matched = new Set()
    return backup.filter(song => !alreadyHere(local, song, matched))
  }
  assert.deepEqual(selected(), backup.slice(1))
  local.push(...selected().map((song, i) => ({ id: i + 3, ...song })))
  assert.deepEqual(selected(), [])
})

test('undated songs still need a matching length, and each local copy counts once', () => {
  const empty = { name: 'Untitled', changed: 0, seconds: 0 }
  const backup = [42, 80].map(seconds => ({ ...empty, seconds }))
  const matched = new Set()
  assert.deepEqual(backup.filter(song => !alreadyHere([empty], song, matched)), backup)
  const local = [{ ...backup[0] }]
  assert.equal(alreadyHere(local, backup[1], matched), undefined)
  assert.equal(alreadyHere(local, backup[0], matched), local[0])
  assert.equal(alreadyHere(local, backup[0], matched), undefined)
})

test('the restore summary names unchecked songs and those never reached after an error', () => {
  const all = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(name => ({ name }))
  const five = all.slice(0, 5)
  const untitled = { name: 'Untitled' }
  assert.equal(
    broughtSummary([...five, untitled], new Set(five)),
    'Brought back 5 of 6 songs. Not brought: “Untitled”. Find them under Songs… in the project menu.',
  )
  assert.equal(
    broughtSummary(all, new Set([all[7]])),
    'Brought back 1 of 8 songs. Not brought: “A”, “B”, “C”, “D”, “E” and 2 more. Find them under Songs… in the project menu.',
  )
  assert.equal(broughtSummary(all.slice(0, 3), new Set()), 'Brought back 0 of 3 songs. Not brought: “A”, “B”, “C”.')
  assert.equal(broughtSummary([], new Set()), 'Done.')
})

test('the restore summary does not name songs that are here already, and still names one that is not', () => {
  const backup = ['A', 'B', 'C'].map((name, i) => ({ name, seconds: 10, changed: i + 1 }))
  const summary = (local, wanted) => {
    const matched = new Set()
    const rows = backup.map((song) => ({ song, same: alreadyHere(local, song, matched), chosen: song.name === wanted }))
    return broughtSummary(wantedSongs(rows), new Set(backup.filter(({ name }) => name === wanted)))
  }
  const found = 'Find them under Songs… in the project menu.'
  assert.equal(summary(backup, 'C'), `Brought back 1 of 1 songs. ${found}`)
  // B is here under the same name, but in an older state.
  assert.equal(summary([backup[0], { ...backup[1], changed: 1 }], 'C'), `Brought back 1 of 2 songs. Not brought: “B”. ${found}`)
})

test('restore stops before counting or replacing a song that only opened in memory', async () => {
  const store = await openStore(() => {}) // No IndexedDB in this process.
  const { rows, read } = makeSongs(2)
  const first = await read(1)
  assert.equal(await store.openProject(first.json, first.samples), true)
  assert.equal(store.writable(), false)
  const choice = { songs: rows.map(song => ({ song, replace: 7 })), all: rows, templates: [] }
  let attempts = 0, deleted = 0
  const { bringBack } = mainParts(['bringBack'], {
    store, broughtSummary, switchSong: enter => enter(),
    readSong: song => read(song.id), checkProject: (_, data) => data,
    bringVersions: async () => '',
  })
  store.deleteSong = async () => { deleted++; return true }
  const restore = () => bringBack(choice, () => attempts++, new AbortController().signal)
  const check = ({ text }) => {
    assert.match(text, /Brought back 0 of 2 songs. Not brought: “Song 1”, “Grüße — 日本 “2””\./)
    assert.match(text, /Keep the backup/)
    assert.doesNotMatch(text, /Find them/)
    assert.equal(deleted, 0)
  }
  check(await restore())
  assert.equal(attempts, 0)

  // Even if the window reports it can write, an absent song row must stop the batch.
  store.writable = () => true
  check(await restore())
  assert.equal(attempts, 1)
})
