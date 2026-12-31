import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { isDue, readBackup, readSong, writeBackup } from './backup.js'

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

const settings = { theme: 'dark', size: 110, carryLanes: false, notesHeight: 200, companionKey: 'secret', output: 'speaker', arrangement: {} }

test('all songs come back equal, with own sounds and only the settings that belong to the person', async () => {
  const { rows, read, whole } = makeSongs(3)
  const { files, open } = shelf()
  const result = await writeBackup({ songs: rows, read, sounds: new Blob(['sounds']), settings, open, now: 1800000000000 })
  assert.deepEqual(result, { files: 1, saved: 3, missing: 0, failed: [] })
  assert.ok(!(await files[0].text()).includes('secret'))
  const found = await readBackup(files[0])
  assert.deepEqual([found.made, found.complete, await found.sounds.text()], [1800000000000, true, 'sounds'])
  assert.deepEqual(found.settings, { theme: 'dark', size: 110, carryLanes: false, notesHeight: 200 })
  for (const [i, song] of found.songs.entries()) {
    assert.deepEqual([song.name, song.changed, song.seconds], [rows[i].name, rows[i].changed, rows[i].seconds])
    const { json, samples } = await readSong(song)
    assert.deepEqual({ json, samples }, { json: whole.get(i + 1).json, samples: whole.get(i + 1).samples })
  }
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
