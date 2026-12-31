// Checks whole, damaged and cut off backups: node --test web/backup-check.test.mjs
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { checkBackup, createOpener } from './backup-check.js'
import { readBackup, writeBackup } from './backup.js'
import { packProject, unpackProject } from './bundle.js'
import { packSounds } from './sound-file.js'
import { instantiate } from './wasm.js'

const encode = (value) => new TextEncoder().encode(JSON.stringify(value))
const tone = (n, frames = 300) => ({ rate: 48000, channels: [Float32Array.from({ length: frames }, (_, i) => Math.sin(i * n) / 2)] })

/** A saved song that plays the samples with these ids. */
const saved = (name, ids) => encode({
  version: 1,
  project: { name, bpm: 120, tracks: [{ id: 1, name: 'One' }, { id: 2, name: 'Two', kind: 2 }], clips: [{ start: 0, dur: 2, track: 1, name: '' }] },
  samples: ids.map((id) => ({ id, name: `take ${id}`, channels: 1, frames: 300 })),
})
const open = (json) => {
  const song = JSON.parse(new TextDecoder().decode(json))
  if (song.version > 1) throw Error('It was made by a newer version of Bloodline.')
  return song
}

/** Writes the songs `[name, listed ids, ids with audio]` into one file. `more` goes to `writeBackup`. */
async function backup(songs, more = {}) {
  const parts = []
  const file = { most: Infinity, put: async (data, position) => void parts.push({ position, data: new Blob([data]) }), close: async () => {}, abort: async () => {} }
  await writeBackup({
    songs: songs.map(([name], i) => ({ id: i, name, changed: 1700000000000, seconds: 65, bytes: 1200 })),
    read: async (i) => ({ json: saved(songs[i][0], songs[i][1]), samples: new Map((songs[i][2] ?? songs[i][1]).map((id) => [id, tone(id)])), missing: 0, links: new Map(songs[i][1].map((id) => [id, `a${id}`])) }),
    sounds: null, settings: {}, open: async () => file, ...more,
  })
  parts.sort((a, b) => a.position - b.position)
  return new Uint8Array(await new Blob(parts.map(({ data }) => data)).arrayBuffer())
}
const named = (bytes, name = 'All.bloodbackup') => new File([bytes], name)
const songs = [['Night', [1, 2]], ['Day', [3]], ['Rain', [4]]]

test('a good backup is complete, with its songs, templates and sounds', async () => {
  const sounds = await packSounds(encode({ version: 1, sounds: [{}], samples: [{ id: 5, name: 'kick', rate: 48000, channels: 1, frames: 300 }] }), new Map([[5, tone(5)]]))
  const template = await packProject(saved('Band', [6]), new Map([[6, tone(6)]]))
  const file = named(await backup(songs, { sounds, templates: [{ id: 1, name: 'Band' }], template: async () => template }))
  const steps = []
  const found = await checkBackup([file], { open, progress: (...step) => steps.push(step) })
  assert.deepEqual(found.songs.map(({ name, tracks, seconds, changed, faults }) => [name, tracks, seconds, changed, faults]), songs.map(([name]) => [name, 1, 65, 1700000000000, []]))
  assert.deepEqual([found.good, found.notes], [true, ['The template “Band”: complete.', 'Your own sounds: complete.']])
  const shares = steps.map(([, , , share]) => share)
  assert.ok(shares.every((share, i) => share <= 1 && (!i || share >= shares[i - 1])) && shares.at(-1) > 0.3)
  assert.deepEqual(steps.at(-1).slice(0, 3), [4, 5, 'your own sounds'])
})

test('one changed byte in a recording is found, with the name of the song and the recording', async () => {
  const bytes = await backup(songs)
  const second = (await readBackup(new Blob([bytes]))).songs[0].file
  const at = Buffer.from(bytes).indexOf(Buffer.from(tone(2).channels[0].buffer))
  assert.ok(at > 0 && at < second.size + 4096)
  bytes[at + 400] ^= 1
  const { good, songs: rows } = await checkBackup([named(bytes)], { open })
  assert.equal(good, false)
  assert.deepEqual(rows.map(({ faults }) => faults), [['Damaged recordings: “take 2”'], [], []])
  // Bringing it in would fail, and the others can still come.
  assert.deepEqual(rows.map(({ song }) => !!song), [false, true, true])
  await assert.rejects(unpackProject(second.slice()).then(async () => unpackProject((await readBackup(new Blob([bytes]))).songs[0].file)), /checksum/)
})

test('a recording that was never there is named, and the song can still be brought in', async () => {
  const { good, songs: rows } = await checkBackup([named(await backup([['Night', [1, 2, 3, 4, 5], [1]]]))], { open })
  assert.deepEqual([good, rows[0].faults, !!rows[0].song], [false, ['Missing recordings: “take 2”, “take 3”, “take 4” and 1 more'], true])
})

test('a file that was cut off names the song it ends in, and says that more is lost', async () => {
  const bytes = await backup(songs)
  const text = Buffer.from(bytes)
  const cut = async (at) => checkBackup([named(bytes.slice(0, at))], { open })
  const within = await cut(text.indexOf('songs/2.bloodline') + 900)
  assert.deepEqual([within.good, within.songs.map(({ name, faults }) => [name, faults])], [false, [['Night', []], ['Day', ['The file ends within this song']]]])
  assert.match(within.notes[0], /^All\.bloodbackup was cut off or is damaged/)
  const between = await cut(text.indexOf('songs/3.json'))
  assert.deepEqual([between.good, between.songs.length, between.notes.length], [false, 2, 1])
  // Only empty blocks come after the end.
  for (let at = 0; at < text.indexOf('end.json'); at += 197) assert.equal((await cut(at)).good, false, `cut at ${at}`)
})

test('earlier versions count too, also those that share recordings', async () => {
  const version = (time, ids) => ({ time, name: '', json: saved('Night', ids), links: new Map(ids.map((id) => [id, `a${id}`])), bytes: 900 })
  const history = (versions) => ({ versions: async (id) => (id ? [] : versions), audio: async (keys) => new Map([...keys].filter((key) => key !== 'a9').map((key) => [key, tone(Number(key.slice(1)))])) })
  const whole = await backup(songs, { history: history([version(3000, [1, 7]), version(2000, [7, 2])]) })
  const good = await checkBackup([named(whole)], { open })
  assert.deepEqual([good.good, good.songs[0].song.versions.length], [true, 2])
  // Only the first version has 7, and both need it.
  whole[Buffer.from(whole).indexOf(Buffer.from(tone(7).channels[0].buffer)) + 400] ^= 1
  assert.deepEqual((await checkBackup([named(whole)], { open })).songs[0].faults, ['1 of 2 earlier versions is damaged', '1 of 2 earlier versions lacks recordings'])
  const lost = await checkBackup([named(await backup(songs, { history: history([version(3000, [9])]) }))], { open })
  assert.deepEqual(lost.songs[0].faults, ['1 of 1 earlier version lacks recordings'])
})

test('a copy from the folder is checked alone, other files are refused, and Stop stops', async () => {
  const copy = named(await (await packProject(saved('Night', [1]), new Map([[1, tone(1)]]))).arrayBuffer(), 'Night 2026-12-31.bloodline')
  const { good, songs: [row] } = await checkBackup([copy], { open })
  assert.deepEqual([good, row.name, row.seconds, row.faults, row.song.file], [true, 'Night 2026-12-31', 2, [], copy])
  const junk = await checkBackup([named(['x'.repeat(5000)]), named(['x'.repeat(5000)], 'a.bloodline')], { open })
  assert.deepEqual([junk.good, junk.songs[0].song, junk.notes.length], [false, null, 1])
  const stop = new AbortController()
  await assert.rejects(checkBackup([copy], { open, signal: stop.signal, progress: () => stop.abort() }), { name: 'AbortError' })
})

const wasm = new URL('../dist/app.wasm', import.meta.url)
test('the app itself opens a saved song in a module of its own, and refuses a damaged or newer one', { skip: !existsSync(wasm) && 'needs the app build' }, async () => {
  const module = await WebAssembly.compile(readFileSync(wasm))
  let made = 0
  const real = createOpener(() => (made++, instantiate(module)))
  const old = named(readFileSync(new URL('../tools/old_songs/97.bloodline', import.meta.url)), 'old.bloodline')
  const found = await checkBackup([old], { open: real })
  assert.deepEqual([found.good, found.songs[0].faults], [true, []])
  assert.ok(found.songs[0].tracks > 0 && found.songs[0].seconds > 0)
  const { json, samples } = await unpackProject(old)
  const song = JSON.parse(new TextDecoder().decode(json))
  const bad = await Promise.all([{ ...song, version: 1e6 }, { ...song, project: { ...song.project, tracks: 7 } }].map(async (x) => named(await (await packProject(encode(x), samples)).arrayBuffer(), 'x.bloodline')))
  const { songs: rows } = await checkBackup(bad, { open: real })
  assert.match(rows[0].faults[0], /newer version/)
  assert.match(rows[1].faults[0], /damaged/)
  assert.equal(made, 3)
})
