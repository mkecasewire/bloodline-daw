import assert from 'node:assert/strict'
import { putInFolder, setState } from './song-folders.js'
import { test } from 'node:test'
import { readBackup, readSong, writeBackup } from './backup.js'
import { alreadyHere, broughtSummary } from './move-songs.js'
import { packProject, unpackProject } from './bundle.js'
import { mainParts } from '../tools/main_parts.mjs'
import { decodeToStore, partsOf, PIECE } from './long-import.js'
import { createPreview } from './preview.js'
import { openStore, whyRefused } from './store.js'
import { createStrays } from './strays.js'

// IndexedDB compares keys that are arrays by what is in them; a Map does not.
const asKey = (key) => (Array.isArray(key) ? JSON.stringify(key) : key)
const fromKey = (key) => (String(key).startsWith('[') ? JSON.parse(key) : key)

// Only the IndexedDB operations used by store.js. Run requests in order, including
// any added by onsuccess. A tab closing before commit loses the entire transaction.
function browser(stores = {}) {
  const refuse = () => { throw new DOMException('A mutation operation was attempted on a database that did not allow mutations.', 'InvalidStateError') }
  const env = {
    now: 1700000000000, messages: [], owner: true, quota: 0, crash: Infinity,
    // How many more values the disk takes before `quota` counts.
    room: 0,
    // As Firefox does: after a write that found the disk full, the next transaction can only delete.
    firefox: false, full: false,
    open: (wanted, options) => openStore((message) => env.messages.push(message), () => env.now, wanted, options),
    audioCount: () => stores.samples.size,
    stored: () => stores,
    songCount: () => stores.project.get('songs')?.songs.length ?? 0,
    backup: () => stores.project.get('before-songs'),
    stored: () => stores,
  }
  // A database without this has the version before there were several songs.
  let updated = !!stores.project?.has('songs')
  const db = {
    createObjectStore() {},
    transaction(names, mode) {
      const queue = []
      function request(work) {
        const req = {}
        queue.push(() => {
          req.result = work()
          if (!tx.error) req.onsuccess?.({ target: req })
        })
        return req
      }
      let draft
      const deletes = env.full && mode === 'readwrite'
      if (mode === 'readwrite') env.full = false
      const tx = {
        abort() { tx.error = new DOMException('Aborted', 'AbortError') },
        objectStore(name) {
          assert.ok(names.includes(name))
          return {
            get: (key) => request(() => structuredClone(draft[name].get(asKey(key)))),
            getAllKeys: () => request(() => [...draft[name].keys()].map(fromKey)),
            delete: (key) => request(() => draft[name].delete(asKey(key))),
            put: (value, key) => deletes ? refuse() : request(() => {
              if (env.quota > 0 && env.room-- <= 0) {
                env.quota--
                env.full = env.firefox
                tx.error = new DOMException('Full', 'QuotaExceededError')
              }
              draft[name].set(asKey(key), structuredClone(value))
              return key
            }),
          }
        },
      }
      queueMicrotask(() => {
        draft = mode === 'readwrite' ? structuredClone(stores) : stores
        for (const run of queue) {
          run()
          if (mode === 'readwrite' && --env.crash <= 0) tx.abort()
          if (tx.error) return tx.onabort({ target: tx })
        }
        if (mode === 'readwrite') stores = draft
        tx.oncomplete?.()
      })
      return tx
    },
  }
  globalThis.indexedDB = {
    open() {
      const req = { result: db }
      queueMicrotask(() => {
        if (updated) return req.onsuccess()
        const oldVersion = stores.versions ? 2 : stores.project ? 1 : 0
        for (const name of ['project', 'samples', 'versions']) stores[name] ??= new Map()
        updated = true
        req.transaction = db.transaction(['project', 'samples', 'versions'], 'readwrite')
        req.transaction.oncomplete = () => req.onsuccess()
        req.onupgradeneeded({ oldVersion, target: req })
      })
      return req
    },
  }
  const locks = {
    async request(name, options, take) {
      if (!env.owner) throw new Error('Another tab holds the lock')
      return take()
    },
  }
  Object.defineProperty(globalThis, 'navigator', { value: { locks }, configurable: true })
  return env
}

const audio = (n) => ({ rate: 48000, channels: [Float32Array.of(n)] })
function song(name, samples = []) {
  const project = { name, bpm: 120, tracks: [{ id: 1 }], clips: [{ start: 6, dur: 2 }] }
  return new TextEncoder().encode(JSON.stringify({ version: 1, project, samples }))
}

test('open and ten minutes of edits keep versions, and naming one does not duplicate it', async () => {
  const env = browser()
  let s = await env.open()
  await s.saveProject(song('first'))
  env.now += 599999
  await s.saveProject(song('second'))
  assert.deepEqual(await s.versions(), [])
  env.now++
  await s.saveProject(song('third'))
  const [v] = await s.versions()
  assert.deepEqual(v, { id: v.id, time: env.now, name: '', tracks: 1, clips: 1, seconds: 5 })
  assert.equal(await s.keepVersion('take'), v.id)
  env.now++
  await s.saveProject(song('fourth'))
  assert.equal((await s.versions()).length, 1)
  s = await env.open()
  env.now += 600000
  await s.saveProject(song('fourth'))
  assert.deepEqual((await s.versions()).map(({ name }) => name), ['', 'take'])
  assert.deepEqual(await s.readVersion(v.id), song('third'))
  assert.deepEqual(await s.project(), song('fourth'))
})

test('reusing an id cannot overwrite old audio, even for identical JSON', async () => {
  const env = browser()
  let s = await env.open()
  const bytes = song('same', [{ id: 1 }])
  await s.putSample(1, audio(1))
  await s.saveProject(bytes)
  const first = { id: await s.keepVersion('first') }
  await s.putSample(1, audio(2))
  await s.saveProject(bytes)
  assert.deepEqual(await s.sample(1, first.id), audio(1))
  assert.deepEqual(await s.sample(1), audio(2))
  assert.equal(await s.restoreVersion(first.id), true)
  assert.deepEqual(await s.sample(1), audio(1))
  const [backup] = await s.versions()
  assert.notEqual(backup.id, first.id)
  assert.deepEqual(await s.leftVersion(), { time: backup.time, name: '' })
  assert.equal(await s.restoreVersion(backup.id), true)
  assert.equal((await s.leftVersion()).name, 'first')
  assert.deepEqual(await s.sample(1), audio(2))
  assert.equal(await s.deleteVersion(first.id), true)
  assert.equal(await s.readVersion(first.id), undefined)
  assert.equal(await s.restoreVersion(first.id), false)
  assert.equal(env.audioCount(), 1)
})

test('the time a file was recorded stays with its audio when the page closes, and goes with it', async () => {
  const env = browser()
  let s = await env.open()
  await s.putSample(1, { ...audio(1), recorded: 12.5 })
  await s.putSample(2, { ...audio(2), recorded: -1 })
  await s.saveProject(song('both', [{ id: 1 }, { id: 2 }]))
  s = await env.open()
  assert.deepEqual(s.recorded(), [[1, 12.5]])
  await s.saveProject(song('one', [{ id: 2 }]))
  assert.deepEqual(s.recorded(), [])
  // The version from when the page opened still had the audio.
  for (const { id } of await s.versions()) await s.deleteVersion(id)
  assert.equal(env.stored().project.get('history').recorded.size, 0)
})

test('legacy numeric keys survive migration and a crash between staging audio and saving its project', async () => {
  const old = song('old', [{ id: 1 }])
  const env = browser({ project: new Map([['current', old]]), samples: new Map([[1, audio(1)]]) })
  const s = await env.open()
  const [first] = await s.versions()
  assert.deepEqual(await s.readVersion(first.id), old)
  await s.putSample(1, audio(2))
  assert.deepEqual(await s.sample(1), audio(2))
  const reopened = await env.open()
  assert.deepEqual(await reopened.project(), old)
  assert.deepEqual(await reopened.sample(1), audio(1))
  assert.equal(env.audioCount(), 1)
  // The host does not await the import before asking to save.
  reopened.putSample(1, audio(3))
  await reopened.saveProject(song('new', [{ id: 1 }]))
  assert.deepEqual(await reopened.sample(1), audio(3))
  assert.deepEqual(await reopened.sample(1, first.id), audio(1))
})

test('random saves, restores and deletions retain exactly the recordings still in use', async () => {
  const env = browser()
  const s = await env.open()
  let seed = 27
  const pick = (n) => Math.floor((seed = seed * 16807 % 2147483647) * n / 2147483647)
  const files = (json) => JSON.parse(new TextDecoder().decode(json)).samples
  let current = song('start')
  await s.saveProject(current)
  // The audio each song needs, by its number.
  const needs = new Map()
  for (let step = 1; step <= 200; step++) {
    env.now += 1000
    const versions = await s.versions()
    const id = versions[pick(versions.length)]?.id
    const samples = files(current)
    const others = (await s.songs()).filter((x) => x.id !== s.song())
    const other = others[pick(others.length)]?.id
    const action = pick(10)
    if (action === 0 && id != null) {
      current = await s.readVersion(id)
      assert.equal(await s.restoreVersion(id), true)
    } else if (action === 1 && id != null) {
      assert.equal(await s.deleteVersion(id), true)
    } else if (action === 2) {
      await s.keepVersion('take ' + step)
    } else if (action === 6 && other) {
      await s.openSong(other)
      current = await s.project()
    } else if (action === 7 && other) {
      assert.equal(await s.deleteSong(other), true)
      needs.delete(other)
    } else if (action === 8) {
      await s.copySong(s.song())
      const copy = (await s.songs()).find((x) => x.changed === env.now && x.id !== s.song())
      const all = [await s.readSong(copy.id), ...(await s.versionsOf(copy.id)).map(({ json }) => json)]
      assert.equal(all.length, 1 + (await s.versions()).length)
      needs.set(copy.id, new Set(all.flatMap(files).map(({ name }) => name)))
    } else {
      if (action === 3) {
        await s.newSong()
        samples.length = 0
      }
      if (action === 4 && samples.length) {
        samples.splice(pick(samples.length), 1)
      } else {
        const next = (samples.at(-1)?.id ?? 0) + 1
        await s.putSample(next, audio(step))
        samples.push({ id: next, name: String(step) })
      }
      current = song(step, samples)
      assert.equal(await s.saveProject(current), true)
    }
    assert.deepEqual(await s.project(), current)
    const live = new Set()
    for (const { id, name } of files(current)) {
      assert.deepEqual(await s.sample(id), audio(Number(name)))
      live.add(name)
    }
    for (const { id } of await s.versions()) {
      for (const sample of files(await s.readVersion(id))) live.add(sample.name)
    }
    needs.set(s.song(), live)
    assert.equal(env.audioCount(), new Set([...needs.values()].flatMap((names) => [...names])).size, `step ${step}`)
  }
  assert.deepEqual(env.messages, [])
})

test('quota pressure sacrifices the oldest unnamed version first, then protects named work', async () => {
  const env = browser()
  const s = await env.open()
  for (const name of ['named', 'old', 'recent']) {
    env.now++
    await s.saveProject(song(name))
    await s.keepVersion(name === 'named' ? name : '')
  }
  const [recent, , named] = await s.versions()
  env.quota = 1
  assert.equal(await s.saveProject(song('latest')), true)
  assert.deepEqual(await s.versions(), [recent, named])
  assert.match(env.messages.join(' '), /version/i)
  env.quota = Infinity
  assert.equal(await s.saveProject(song('too big')), false)
  assert.deepEqual(await s.project(), song('latest'))
  assert.deepEqual(await s.readVersion(named.id), song('named'))
})

test('close after each request while restoring, deleting and starting over, then recover both songs', async () => {
  for (let step = 1; step < 100; step++) {
    const env = browser()
    const s = await env.open()
    const a = song('first', [{ id: 1 }])
    const b = song('second', [{ id: 2 }])
    const c = song('new', [{ id: 1 }])
    await s.putSample(1, audio(1))
    await s.saveProject(a)
    const id = await s.keepVersion('first')
    await s.putSample(2, audio(2))
    await s.saveProject(b)
    env.crash = step
    await s.restoreVersion(id)
    if (env.crash > 0) await s.deleteVersion(id)
    if (env.crash > 0) await s.newSong().catch(() => {})
    if (env.crash > 0) await s.putSample(1, audio(3))
    if (env.crash > 0) await s.saveProject(c)
    const crashed = env.crash <= 0
    env.crash = Infinity
    const reopened = await env.open()
    if (!crashed) {
      assert.deepEqual(await reopened.project(), c)
      assert.deepEqual(await reopened.sample(1), audio(3))
    }
    await reopened.openSong(1)
    const versions = new Map()
    for (const { id } of await reopened.versions()) {
      versions.set(new TextDecoder().decode(await reopened.readVersion(id)), id)
    }
    for (const [bytes, key] of [[a, 1], [b, 2]]) {
      const target = versions.get(new TextDecoder().decode(bytes))
      assert.equal(await reopened.restoreVersion(target), true, `step ${step}, song ${key}`)
      assert.deepEqual(await reopened.project(), bytes)
      assert.deepEqual(await reopened.sample(key), audio(key))
    }
    if (!crashed) return
  }
  assert.fail('The final save never completed')
})

test('the tab without the lock cannot create, erase or restore a version', async () => {
  const env = browser()
  const s = await env.open()
  await s.saveProject(song('saved'))
  const id = await s.keepVersion('keep')
  await s.saveProject(song('current'))
  env.owner = false
  const other = await env.open()
  assert.equal(other.writable(), false)
  assert.equal(await other.keepVersion('blocked'), false)
  assert.equal(await other.deleteVersion(id), false)
  assert.equal(await other.restoreVersion(id), false)
  await other.newSong()
  assert.deepEqual(await s.project(), song('current'))
  assert.deepEqual(await s.readVersion(id), song('saved'))
  assert.equal((await s.versions()).length, 1)
})

test('an unreadable legacy save keeps its audio until the user deletes it', async () => {
  for (const text of ['{', '{"project":{"bpm":100,"clips":[],"tracks":[]}}']) {
    const bytes = new TextEncoder().encode(text)
    const env = browser({ project: new Map([['current', bytes]]), samples: new Map([[1, audio(1)]]) })
    const s = await env.open()
    assert.deepEqual(await s.project(), bytes)
    assert.equal(env.audioCount(), 1)
    s.protect()
    assert.equal(await s.saveProject(song('unwanted')), false)
    await s.newSong()
    assert.equal(await s.saveProject(song('new')), true)
    assert.equal(env.audioCount(), 1)
    assert.equal(await s.deleteSong(1), true)
    assert.equal(env.audioCount(), 0)
  }
})

test('no room for a new song leaves the old one open', async () => {
  const env = browser()
  const s = await env.open()
  await s.saveProject(song('current'))
  env.quota = Infinity
  await assert.rejects(s.newSong(), { name: 'QuotaExceededError' })
  env.quota = 0
  assert.equal(s.song(), 1)
  assert.deepEqual(await s.project(), song('current'))
  await s.newSong()
  assert.equal(await s.saveProject(song('new')), true)
  assert.deepEqual(await s.readSong(1), song('current'))
})

test('songs keep their own versions, names and sizes, and the last one opens by itself', async () => {
  const env = browser()
  let s = await env.open()
  const sample = { id: 1, frames: 1, channels: 1 }
  await s.putSample(1, audio(1))
  await s.saveProject(song('one', [sample]))
  await s.keepVersion('kept')
  await s.newSong()
  env.now += 1000
  assert.equal(await s.sample(1), undefined)
  assert.deepEqual(await s.versions(), [])
  await s.putSample(1, audio(2))
  const two = song('two', [sample])
  await s.saveProject(two)
  assert.deepEqual(await s.songs(), [
    { id: 2, name: 'two', changed: env.now, seconds: 5, bytes: two.length + 4 },
    { id: 1, name: 'one', changed: env.now - 1000, seconds: 5, bytes: two.length + 4 },
  ])
  assert.equal(await s.renameSong(1, 'first'), true)
  s = await env.open()
  assert.equal(s.song(), 2)
  assert.deepEqual(await s.sample(1), audio(2))
  await s.openSong(1)
  assert.deepEqual(await s.project(), song('first', [sample]))
  assert.deepEqual(await s.sample(1), audio(1))
  assert.deepEqual((await s.versions()).map(({ name }) => name), ['kept'])
  // The open song stays.
  assert.equal(await s.deleteSong(1), false)
  assert.equal((await env.open()).song(), 1)
  assert.deepEqual(env.messages, [])
})

test('the update keeps the old song untouched until the new version has saved it whole', async () => {
  const [json, older] = [song('mine', [{ id: 1 }, { id: 2 }]), song('older', [{ id: 3 }])]
  const history = {
    revision: 9, staged: new Map(), links: new Map([[1, 'audio:2:1'], [2, 'audio:3:2']]),
    versions: [{ id: 5, time: 1700000000000, name: 'mix', tracks: 1, clips: 1, seconds: 5, links: new Map([[3, 'audio:4:3']]) }],
  }
  const env = browser({
    project: new Map([['current', json], ['history', history]]),
    samples: new Map([['audio:2:1', audio(1)], ['audio:3:2', audio(2)], ['audio:4:3', audio(3)]]),
    versions: new Map([[5, older]]),
  })
  let s = await env.open()
  const copy = { json, history, versions: new Map([[5, older]]) }
  assert.deepEqual(env.backup(), copy)
  assert.deepEqual(await s.project(), json)
  assert.deepEqual([await s.sample(1), await s.sample(2), await s.sample(3, 5)], [audio(1), audio(2), audio(3)])
  // Neither a deleted version, nor a save that fails, nor another song touches it.
  for (const { id } of await s.versions()) await s.deleteVersion(id)
  env.quota = 1
  assert.equal(await s.saveProject(song('changed', [{ id: 1 }])), false)
  await s.newSong()
  await s.saveProject(song('second'))
  s = await env.open()
  await s.openSong(1)
  assert.deepEqual(env.backup(), copy)
  assert.equal(env.audioCount(), 3)
  // A save that lists audio which is not there is not whole.
  await s.saveProject(song('changed', [{ id: 1 }, { id: 7 }]))
  assert.deepEqual(env.backup(), copy)
  await s.openSong(2)
  await s.putSample(1, audio(8))
  await s.saveProject(song('second', [{ id: 1 }]))
  await s.openSong(1)
  await s.saveProject(song('changed', [{ id: 1 }]))
  assert.equal(env.backup(), undefined)
  assert.deepEqual(await s.sample(1), audio(1))
  await s.openSong(2)
  assert.deepEqual(await s.sample(1), audio(8))
})

test('without Web Locks, opening a tab leaves imports alone and stale writes fail', async () => {
  const env = browser()
  delete navigator.locks
  const writer = await env.open()
  const old = song('initial', [{ id: 1 }])
  await writer.putSample(1, audio(1))
  await writer.saveProject(old)
  await writer.putSample(1, audio(2))
  const second = await env.open()
  assert.deepEqual(await second.sample(1), audio(1))
  assert.deepEqual(await writer.sample(1), audio(2))
  assert.equal(await writer.saveProject(song('edited', [{ id: 1 }])), true)
  assert.equal(await second.saveProject(song('stale')), false)
  assert.equal(second.writable(), false)
  assert.deepEqual(await writer.sample(1), audio(2))
})

test('saved bytes are independent of the caller’s buffer', async () => {
  const env = browser()
  const s = await env.open()
  const json = song('first')
  await s.saveProject(json)
  json.fill(0)
  const id = await s.keepVersion('first')
  assert.deepEqual(await s.readVersion(id), song('first'))
})

test('a full disk can refuse a backup without losing the current project or the restore target', async () => {
  const env = browser()
  const s = await env.open()
  const original = song('first', [{ id: 1 }])
  await s.putSample(1, audio(1))
  await s.saveProject(original)
  const target = await s.keepVersion()
  await s.putSample(1, audio(2))
  await s.saveProject(song('second', [{ id: 1 }]))
  env.quota = Infinity
  assert.equal(await s.restoreVersion(target), false)
  assert.deepEqual(await s.sample(1), audio(2))
  assert.deepEqual(await s.sample(1, target), audio(1))
  env.quota = 0
  assert.equal(await s.restoreVersion(target), true)
  const [backup] = await s.versions()
  assert.deepEqual(await s.sample(1, backup.id), audio(2))
})

test('undoing every edit before the next checkpoint leaves one version', async () => {
  const env = browser()
  const s = await env.open()
  await s.saveProject(song('first'))
  const id = await s.keepVersion('pinned')
  await s.saveProject(song('changed'))
  await s.saveProject(song('first'))
  assert.equal(await s.keepVersion(), id)
  assert.equal((await s.versions()).length, 1)
})

test('a project file becomes a song of its own with the same ids, whole or not at all', async () => {
  const mine = song('mine', [{ id: 1 }, { id: 2 }])
  const bytes = song('file', [{ id: 1 }, { id: 3 }])
  const { json, samples } = await unpackProject(await packProject(bytes, new Map([[1, audio(5)], [3, audio(6)]])))
  let outcomes = ''
  // Close the page after each request in turn, until opening gets through.
  for (let crash = 1; !outcomes.endsWith('new'); crash++) {
    const env = browser()
    let s = await env.open()
    await s.putSample(1, audio(1))
    await s.putSample(2, audio(2))
    await s.saveProject(mine)
    env.crash = crash
    const opened = await s.openProject(json, samples)
    env.crash = Infinity
    s = await env.open()
    assert.deepEqual(await s.project(), opened ? bytes : mine)
    assert.deepEqual(await s.sample(1), audio(opened ? 5 : 1))
    assert.deepEqual(await s.sample(2), opened ? undefined : audio(2))
    assert.deepEqual(await s.sample(3), opened ? audio(6) : undefined)
    if (opened) {
      await s.openSong(1)
      assert.deepEqual(await s.project(), mine)
      assert.deepEqual(await s.sample(1), audio(1))
    } else assert.equal(env.audioCount(), 2)
    outcomes += opened ? 'new' : 'old '
  }
  assert.ok(outcomes.startsWith('old old '))
})

test('the player gets the part of a long recording that it needs first, from the file or from storage, and never that of another song', async () => {
  const env = browser()
  const s = await env.open()
  const long = (sign) => ({ rate: 48000, channels: [Float32Array.from({ length: 2 ** 21 + 5 }, (_, i) => sign * i)] })
  await s.putSample(1, long(-1))
  await s.saveProject(song('mine', [{ id: 1 }]))
  assert.equal(await s.openProject(song('file', [{ id: 1 }, { id: 2 }]), new Map([[1, long(1)], [2, audio(6)]])), true)
  const block = 16384
  // The first time from memory, then from storage.
  for (let i = 0; i < 2; i++) {
    const { rate, frames, at, channels: [data] } = await s.samplePart(1, 12, 20, block)
    assert.deepEqual([rate, frames, at, data.length % block, data[0], data.at(-1)], [48000, 2 ** 21 + 5, 35 * block, 0, at, at + data.length - 1])
    assert(at + data.length >= 20 * 48000)
  }
  // Short ones, and those of which most is needed, come whole.
  assert.deepEqual(await s.samplePart(2, 0, 1, block), { at: 0, frames: audio(6).channels[0].length, ...audio(6) })
  assert.equal((await s.samplePart(1, 5, 40, block)).channels[0].length, 2 ** 21 + 5)
  assert.equal(await s.openProject(song('other', [{ id: 1 }]), new Map([[1, long(1)]])), true)
  await s.openSong(1)
  assert.equal((await s.samplePart(1, 12, 20, block)).channels[0][1], -(35 * block + 1))
  assert.equal(await s.samplePart(9, 0, 1, block), undefined)
})

test('each stored piece of a long recording holds only its own sound', async () => {
  const env = browser()
  const s = await env.open()
  const long = { rate: 48000, channels: [1, -1].map((sign) => Float32Array.from({ length: 5 * 2 ** 19 + 7 }, (_, i) => sign * i)) }
  await s.putSample(42, long)
  assert.deepEqual(await s.sample(42), long)
  const pieces = [...env.stored().samples.values()].filter(Array.isArray)
  assert.deepEqual(pieces.map(([left]) => left.length).sort((a, b) => a - b), [7, ...Array(5).fill(2 ** 19)])
  for (const side of pieces.flat()) assert.equal(side.buffer.byteLength, side.byteLength)
})

test('what is changed while a project file is being stored stays in the song before', async () => {
  const env = browser()
  let s = await env.open()
  await s.putSample(1, audio(1))
  await s.saveProject(song('mine', [{ id: 1 }]))
  await s.keepVersion('before')
  const late = song('mine, changed', [{ id: 1 }])
  let mine = await s.project()
  const progress = (count) => { if (count === 1) mine = late }
  assert.equal(await s.openProject(song('file', [{ id: 1 }]), new Map([[1, audio(5)], [2, audio(6)]]), progress, () => mine), true)
  s = await env.open()
  assert.deepEqual(await s.project(), song('file', [{ id: 1 }]))
  await s.openSong(1)
  assert.deepEqual(await s.project(), late)
  assert.deepEqual(await s.sample(1), audio(1))
})

test('what is begun in an empty song while a project file is being stored is kept as a version', async () => {
  const s = await browser().open()
  const late = song('begun', [{ id: 1 }])
  assert.equal(await s.openProject(song('file'), new Map(), undefined, () => late), true)
  assert.equal(s.song(), 1)
  const [version] = await s.versions()
  assert.deepEqual(await s.readVersion(version.id), late)
  assert.deepEqual(await s.project(), song('file'))
})

test('a recording too long for one stored value survives a reload, a project file and the clean-up', async () => {
  const env = browser()
  const frames = (1 << 20) + 5
  const long = { rate: 48000, channels: [1, 2].map((n) => Float32Array.from({ length: frames }, (_, i) => (i % 9973) * n / 32768)) }
  const same = (sample) => sample?.rate === 48000 && sample.channels.length === 2 &&
    sample.channels.every((data, i) => Buffer.from(data.buffer).equals(Buffer.from(long.channels[i].buffer)))
  let s = await env.open()
  await s.putSample(1, long)
  await s.saveProject(song('take', [{ id: 1 }]))
  // What it is, and three pieces of at most 2^19 frames.
  assert.equal(env.audioCount(), 4)
  s = await env.open()
  assert.ok(same(await s.sample(1)))

  const { json, samples } = await unpackProject(await packProject(await s.project(), new Map([[1, await s.sample(1)]])))
  assert.equal(await s.openProject(json, samples), true)
  s = await env.open()
  assert.equal(s.song(), 2)
  assert.ok(same(await s.sample(1)))
  assert.equal(env.audioCount(), 8)
  assert.equal(await s.deleteSong(1), true)
  assert.equal(env.audioCount(), 4)
  assert.ok(same(await s.sample(1)))
  await s.saveProject(song('empty'))
  for (const { id } of await s.versions()) await s.deleteVersion(id)
  assert.equal(env.audioCount(), 0)
})

test('no room for a project file leaves everything as it was, and a second tab opens it in memory only', async () => {
  const env = browser()
  const s = await env.open()
  await s.putSample(1, audio(1))
  await s.saveProject(song('mine', [{ id: 1 }]))
  env.quota = Infinity
  assert.equal(await s.openProject(song('file', [{ id: 1 }]), new Map([[1, audio(5)]])), false)
  assert.match(env.messages.at(-1), /no storage space left.*has not changed/)
  env.quota = 0
  assert.deepEqual(await s.sample(1), audio(1))
  env.owner = false
  const other = await env.open()
  assert.equal(await other.openProject(song('file', [{ id: 1 }, { id: 2 }]), new Map([[2, audio(5)]])), true)
  assert.equal(await other.sample(1), undefined)
  assert.deepEqual(await other.sample(2), audio(5))
  assert.deepEqual(await (await env.open()).project(), song('mine', [{ id: 1 }]))
})

test('a recording under way survives saving, a reload and the clean-up, until its project has it', async () => {
  const env = browser()
  let s = await env.open()
  await s.saveProject(song('one'))
  const piece = (from) => [Float32Array.of(from, from + 1, from + 2)]
  await s.rescue.begin({ rate: 48000, played: 7 })
  // The end of a gap in the middle stays silent, and frames sort as numbers.
  for (const at of [9, 12, 1000]) await s.rescue.piece(at, piece(at), ...(at === 1000 ? [{ at: 15, frames: 985 }] : []))
  await s.putSample(5, audio(5))
  await s.saveProject(song('two'))
  s = await env.open()
  const { from, end, channels, rate, played, gaps } = await s.rescue.read()
  assert.deepEqual(gaps, [{ at: 6, frames: 985 }])
  const sound = await s.rescue.sound(0)
  assert.deepEqual([from, end, rate, played, channels, sound.length], [9, 1003, 48000, 7, 1, 994])
  assert.deepEqual([...sound.subarray(0, 7), sound[993]], [9, 10, 11, 12, 13, 14, 0, 1002])
  // The next recording takes its place, and one without sound is nothing.
  await s.rescue.begin({ rate: 48000, played: 7 })
  assert.equal(await s.rescue.read(), undefined)
  await s.rescue.piece(1, piece(1))
  await s.rescue.piece(1000, piece(1000))
  // What the project has already goes, and the rest stays and goes on.
  await s.rescue.end(1000)
  await s.rescue.piece(1003, piece(1003))
  const rest = await s.rescue.read()
  assert.deepEqual([rest.from, rest.end, rest.rate], [1000, 1006, 48000])
  await s.rescue.end()
  await s.rescue.piece(4, piece(4))
  assert.equal(await s.rescue.read(), undefined)
})

test('eight inputs of a recording come back one by one, and one that an older page kept does too', async () => {
  const env = browser()
  let s = await env.open()
  await s.rescue.begin({ rate: 48000, played: 0, parts: [[0], [1, 2]] })
  for (const at of [0, 2]) await s.rescue.piece(at, Array.from({ length: 8 }, (_, i) => Float32Array.of(at + i / 8, i)))
  s = await env.open()
  const { channels, parts } = await s.rescue.read()
  assert.deepEqual([channels, parts], [8, [[0], [1, 2]]])
  for (let i = 0; i < 8; i++) assert.deepEqual([...(await s.rescue.sound(i))], [i / 8, i, 2 + i / 8, i])
  await s.rescue.end()
  const db = await new Promise((resolve) => {
    const opening = indexedDB.open()
    opening.onsuccess = () => resolve(opening.result)
  })
  const pieces = db.transaction(['samples'], 'readwrite').objectStore('samples')
  pieces.put({ rate: 48000, played: 0 }, 'rescue')
  pieces.put([Float32Array.of(1, 2), Float32Array.of(3, 4)], ['rescue', 5])
  pieces.put([Float32Array.of(5), Float32Array.of(6)], ['rescue', 7])
  const old = await s.rescue.read()
  assert.deepEqual([old.from, old.end, old.channels, [...(await s.rescue.sound(1))]], [5, 8, 2, [3, 4, 6]])
})

test('played notes are kept in order beside the sound of a take, or alone', async () => {
  const env = browser()
  let s = await env.open()
  await s.rescue.begin({ at: 2, track: 3 })
  for (const n of [2, 10, 9]) await s.rescue.notes(n, { events: [[1, n, 60, 1]], seconds: n })
  s = await env.open()
  const seconds = ({ notes }) => notes.map((part) => part.seconds)
  const alone = await s.rescue.read()
  assert.deepEqual([alone.at, alone.track, alone.channels, seconds(alone)], [2, 3, undefined, [2, 9, 10]])
  await s.rescue.begin({ rate: 48000, played: 0, track: 3 })
  await s.rescue.notes(1, { events: [], seconds: 1 })
  await s.rescue.piece(5, [Float32Array.of(1)])
  const both = await s.rescue.read()
  assert.deepEqual([both.from, both.channels, seconds(both)], [5, 1, [1]])
  await s.rescue.end()
  assert.equal(await s.rescue.read(), undefined)
})

test('a recording that found no room keeps its copy on the disk during the next one, until it is stored', async () => {
  const env = browser()
  let s = await env.open()
  const copy = async () => (await s.rescue.read())?.at
  await s.saveProject(song('one'))
  await s.rescue.begin({ rate: 48000, played: 0, at: 7 })
  await s.rescue.piece(0, [Float32Array.of(1, 2)])
  env.quota = 9
  await s.putSample(1, audio(1))
  assert.equal(await s.saveProject(song('two', [{ id: 1 }])), false)
  await s.rescue.hold([1])

  // The next one is stopped in its count-in, and one after that goes on.
  await s.rescue.begin({ rate: 48000, played: 0, at: 8 })
  assert.match(env.messages.at(-1), /last recording is not stored.*a crash would lose it/)
  await s.rescue.end()
  await s.rescue.begin({ rate: 48000, played: 0, at: 9 })
  await s.rescue.piece(5, [Float32Array.of(3)])
  assert.equal(await copy(), 7)
  s = await env.open()
  assert.deepEqual([await copy(), ...(await s.rescue.sound(0))], [7, 1, 2])

  // Brought back, and now there is room.
  await s.putSample(2, audio(1))
  await s.rescue.hold([2])
  assert.equal(await copy(), 7)
  env.quota = 0
  assert.equal(await s.saveProject(song('three', [{ id: 2 }])), true)
  assert.equal(await copy(), undefined)
  await s.rescue.begin({ rate: 48000, played: 0, at: 10 })
  await s.rescue.piece(0, [Float32Array.of(1)])
  assert.equal(await copy(), 10)

  // Without ids only the next page can try again. While pieces still come, those after the stored ones stay.
  await s.rescue.hold()
  await s.saveProject(song('four', [{ id: 2 }]))
  await s.rescue.end()
  assert.equal(await copy(), 10)
  s = await env.open()
  await s.putSample(3, audio(1))
  await s.rescue.hold([3], false)
  await s.saveProject(song('five', [{ id: 3 }]))
  assert.equal(await copy(), 10)
  await s.rescue.end()
  assert.equal(await copy(), undefined)
})

test('a file that finds no room holds up neither the song nor the files that do, and is saved later', async () => {
  const env = browser()
  env.firefox = true
  let s = await env.open()
  await s.saveProject(song('one'))
  env.quota = 1
  await s.putSample(1, audio(1))
  await s.putSample(2, audio(2))
  env.quota = 1
  assert.equal(await s.saveProject(song('two', [{ id: 1 }, { id: 2 }])), false)
  assert.match(env.messages.at(-1), /^An audio file could not be saved with the song: the browser has no storage space left/)
  assert.deepEqual(await s.sample(1), audio(1))
  const { project, samples } = env.stored()
  const { links } = project.get('history')
  assert.deepEqual([project.get('current'), links.has(1), samples.get(links.get(2))], [song('two', [{ id: 1 }, { id: 2 }]), false, audio(2)])
  assert.equal(await s.saveProject(song('two', [{ id: 1 }, { id: 2 }])), true)
  s = await env.open()
  assert.deepEqual(await s.sample(1), audio(1))
})

test('in Firefox a save without room for the undo steps still saves the song, and says the true reason if it cannot', async () => {
  const env = browser()
  env.firefox = true
  const s = await env.open()
  env.quota = 1
  assert.equal(await s.saveProject(song('one'), undefined, kept('one')), true)
  assert.deepEqual([env.messages, await s.project()], [[], song('one')])
  env.quota = 9
  assert.equal(await s.saveProject(song('two'), undefined, kept('two')), false)
  assert.match(env.messages[0], /could not be saved: the browser has no storage space left/)
})

test('no room for the copy of a recording is told once, and the project is still saved', async () => {
  const env = browser()
  const s = await env.open()
  await s.rescue.begin({ rate: 48000, played: 0 })
  env.quota = 1
  await s.rescue.piece(0, [Float32Array.of(1)])
  await s.rescue.piece(1, [Float32Array.of(1)])
  assert.equal(env.messages.length, 1)
  assert.match(env.messages[0], /a crash would lose it/)
  assert.equal(await s.saveProject(song('one')), true)
})

test('a song from a newer Bloodline is not called damaged', () => {
  const saved = (text) => new TextEncoder().encode(text)
  assert.match(whyRefused(saved('{"version":23}'), saved('{"version":22}')), /a newer version of Bloodline/)
  for (const text of ['{"version":22}', '{"version":23', '[]', 'null']) assert.match(whyRefused(saved(text), saved('{"version":22}')), /damaged/)
})

test('a page that closes before its last change is stored loses nothing, and never brings back an older song', async () => {
  const kept = new Map()
  globalThis.localStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, text) => kept.set(key, text), removeItem: (key) => kept.delete(key) }
  const env = browser()
  let s = await env.open()
  await s.saveProject(song('first'))
  // The browser ends the writes of a page that goes away.
  await s.putSample(1, audio(1))
  s.leave(song('Käse 🎹', [{ id: 1 }]))
  s = await env.open()
  assert.deepEqual(await s.project(), song('Käse 🎹', [{ id: 1 }]))
  assert.deepEqual(await s.sample(1), audio(1))
  assert.equal(kept.size, 0)

  // What is stored already needs no second copy.
  s.leave(await s.project())
  assert.equal(kept.size, 0)
  // The page was only hidden, and went on.
  s.leave(song('hidden'))
  await s.saveProject(song('later'))
  s = await env.open()
  assert.deepEqual(await s.project(), song('later'))

  // Another project is on its way in: neither the empty page nor the old song may replace what the database decides.
  s.leave(song('hidden'))
  const cleared = s.newSong()
  s.leave(song('empty'))
  await cleared
  assert.equal(await s.project(), undefined)
  assert.equal(kept.size, 1)

  // Each song has its own copy. That of a new song counts although the list does not have it yet.
  s.leave(song('new'))
  s = await env.open(s.song())
  assert.deepEqual([s.song(), await s.project()], [2, song('new')])
  await s.openSong(1)
  assert.deepEqual(await s.project(), song('hidden'))
  assert.equal(kept.size, 0)

  // A second tab saves nothing.
  env.owner = false
  s = await env.open()
  s.leave(song('second tab'))
  assert.equal(kept.size, 0)
  assert.deepEqual(env.messages, ['This song is already open in another tab. Changes made in this one are not saved.'])

  // No room for the copy, or no storage at all.
  env.owner = true
  globalThis.localStorage = { getItem() { throw Error('no') }, setItem() { throw Error('full') }, removeItem() { throw Error('no') } }
  s = await env.open()
  s.leave(song('too large'))
  assert.equal(await s.saveProject(song('still works')), true)
  delete globalThis.localStorage
})

// A song with a plugin for each of `settings`, as `app_save` and `app_save_apart` write it, and what `app_setting` reads.
function plugins(name, settings, samples = []) {
  const write = (version, state) => new TextEncoder().encode(JSON.stringify({ version, samples, project: {
    name, bpm: 120, clips: [{ start: 6, dur: 2 }], tracks: settings.map((text) => ({ effects: [{ plugin: { name: '"state":"#1-1"', state: state(text) } }] })),
  } }))
  const key = (text) => `#${text.length}-${text.slice(0, 1)}`
  const asked = []
  const read = (wanted) => {
    asked.push(wanted)
    return new TextEncoder().encode(settings.find((text) => key(text) === wanted))
  }
  return { whole: write(66, (text) => text), apart: write(1000066, key), read, asked }
}
// The difference between two long lists of bytes would take minutes to print.
const same = (a, b, message) => assert.ok(Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0, message)
const long = (letter) => letter.repeat(20000)
const settingsIn = (env) => [...env.stored().samples.keys()].filter((key) => String(key).startsWith('setting:')).length

test('long settings are written once, and every song, version and copy has its own back', async () => {
  const env = browser()
  let s = await env.open()
  assert.deepEqual([await s.project(), await s.project()], [undefined, undefined])
  const one = plugins('one', [long('A'), long('B'), long('A')])
  assert.equal(await s.saveProject(one.apart, one.read), true)
  assert.deepEqual([one.asked.length, settingsIn(env)], [2, 2])
  same(await s.project(), one.whole)
  const [row] = await s.songs()
  assert.ok(Math.abs(row.bytes - one.whole.length) < 10)
  const first = await s.keepVersion('one')

  // Only what is new, beside the small rest.
  const two = plugins('two', [long('A'), long('C')])
  assert.equal(await s.saveProject(two.apart, two.read), true)
  assert.deepEqual(two.asked, ['#20000-C'])
  assert.ok(env.stored().project.get('current').length < 1000)
  assert.equal(settingsIn(env), 3)
  same(await s.readVersion(first), one.whole)
  // A backup reads the versions of any song.
  same((await s.versionsOf(1)).find(({ name }) => name === 'one').json, one.whole)
  await s.copySong(1)

  s = await env.open()
  same(await s.project(), two.whole)
  assert.equal(await s.restoreVersion(first), true)
  same(await s.project(), one.whole)
  for (const { id } of await s.versions()) if (id !== first) same(await s.readVersion(id), two.whole)

  // The copy keeps what the first song lets go of: its own two, and one more of the version that came along.
  await s.openSong(2)
  assert.equal(await s.deleteSong(1), true)
  assert.equal(settingsIn(env), 3)
  same((await s.versionsOf(2)).find(({ name }) => name === 'one').json, one.whole)
  const copy = plugins('one copy', [long('A'), long('C')])
  copy.whole = plugins('two copy', [long('A'), long('C')]).whole
  same(await s.project(), copy.whole)
  same(await s.readSong(2), copy.whole)
  same((await s.wholeSong(2)).json, copy.whole)
  // A whole song needs nothing beside it.
  await s.saveProject(copy.whole)
  for (const { id } of await s.versions()) await s.deleteVersion(id)
  assert.equal(settingsIn(env), 0)
  same(await s.project(), copy.whole)
  assert.deepEqual(env.messages, [])
})

test('a variant has its long settings when it is opened and in a backup', async () => {
  const s = await browser().open()
  const [one, two] = [plugins('one', [long('A')]), plugins('two', [long('B')])]
  await s.saveProject(one.apart, one.read)
  await s.tryVariant('Second')
  await s.saveProject(two.apart, two.read)
  const [original] = (await s.variants()).others
  same((await s.wholeSong(1, original.id)).json, one.whole)
  same((await s.wholeSong(1, original.id, 'other')).json, plugins('other', [long('A')]).whole)
  assert.equal(await s.switchVariant(original.id), true)
  same(await s.project(), one.whole)
  same((await s.wholeSong(1, (await s.variants()).others[0].id)).json, two.whole)
})

test('a page that ends while settings change leaves the song before or after, whole', async () => {
  const [one, two] = [plugins('one', [long('A'), long('B')]), plugins('two', [long('B'), long('C')])]
  for (let step = 1; step < 100; step++) {
    const env = browser()
    const s = await env.open()
    await s.saveProject(one.apart, one.read)
    env.crash = step
    const saved = await s.saveProject(two.apart, two.read)
    env.crash = Infinity
    const found = await (await env.open()).project()
    same(found, saved ? two.whole : one.whole, `step ${step}`)
    if (saved) return assert.ok(step > 5)
  }
  assert.fail('The save never completed')
})

test('no room for new settings leaves the song and its settings as they were, and the next save has them', async () => {
  const env = browser()
  let s = await env.open()
  const [one, two] = [plugins('one', [long('A')]), plugins('two', [long('B')])]
  await s.saveProject(one.apart, one.read)
  env.quota = 1
  assert.equal(await s.saveProject(two.apart, two.read), false)
  assert.match(env.messages[0], /could not be saved: the browser has no storage space left/)
  same(await s.project(), one.whole)
  assert.equal(await s.saveProject(two.apart, two.read), true)
  same(await (await env.open()).project(), two.whole)
  assert.equal(settingsIn(env), 1)
  // Without its settings, a song is not taken.
  s = await env.open()
  assert.equal(await s.saveProject(one.apart, () => new Uint8Array(0)), false)
  same(await s.project(), two.whole)
})

test('what a closing page leaves has its settings, however many of its saves still happen', async () => {
  const [one, two, back] = [plugins('one', [long('A')]), plugins('two', [long('B')]), plugins('back', [long('A')])]
  for (let step = 1; step < 100; step++) {
    const kept = new Map()
    globalThis.localStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, text) => kept.set(key, text), removeItem: (key) => kept.delete(key) }
    const env = browser()
    let s = await env.open()
    await s.saveProject(one.apart, one.read)
    // Stored settings need no second place.
    s.leave(back.apart, back.read)
    assert.deepEqual([[...kept.keys()], back.asked.length], [['bloodline.left-apart'], 0])
    // This save lets go of the settings that the song has again after the next one.
    env.crash = step
    const saves = [s.saveProject(two.apart, two.read), s.saveProject(back.apart, back.read)]
    s.leave(back.apart, back.read)
    assert.deepEqual([...kept.keys()], ['bloodline.left'])
    // The page is gone, so nothing in it can take this back.
    const left = new Map(kept)
    const [, done] = await Promise.all(saves)
    for (const [key, text] of left) kept.set(key, text)
    env.crash = Infinity
    s = await env.open()
    same(await s.project(), back.whole, `step ${step}`)
    assert.equal(kept.size, 0)
    delete globalThis.localStorage
    back.asked.length = 0
    if (done) return
  }
  assert.fail('The saves never completed')
})

test('a second tab opens the song as it was, although the first lets go of its settings', async () => {
  const env = browser()
  const s = await env.open()
  const [one, two] = [plugins('one', [long('A')]), plugins('two', [long('B')])]
  await s.saveProject(one.apart, one.read)
  env.owner = false
  const other = await env.open()
  await s.saveProject(two.apart, two.read)
  same(await other.project(), one.whole)
  same(await other.project(), one.whole)
  assert.equal(await other.saveProject(one.apart, one.read), false)
  same(await s.project(), two.whole)
})

function pageStorage() {
  const kept = new Map()
  globalThis.localStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, text) => kept.set(key, text), removeItem: (key) => kept.delete(key) }
  return kept
}

/** The page during an import: the app's list of files, and the store it plays from. `at` is called between any two steps. */
function importer(store, at = async () => {}) {
  const shown = new Set()
  const used = new Set()
  let next = 10
  const strays = createStrays({
    store,
    changed() {},
    cancel: (id) => !used.has(id) && shown.delete(id),
    async importSample(name, sample, begun) {
      const id = next++
      begun(id)
      await at()
      // With the last of its sound the app shows a file, and the page goes on a moment later.
      shown.add(id)
      await at()
      return id
    },
  })
  return { shown, used, strays }
}

test('a file of an import can be heard at every moment, also after the open song was saved', async () => {
  const s = await browser().open()
  await s.saveProject(song('mine'))
  const reports = []
  const heard = []
  const preview = createPreview({
    store: s, report: (text) => reports.push(text), onState() {},
    context: () => ({ createBuffer: () => ({ copyToChannel: (data) => heard.push(data[0]) }) }),
  })
  let saves = 0
  const page = importer(s, async () => {
    for (const id of page.shown) {
      await preview.select(0)
      await preview.select(id)
    }
    // The open song is saved while the import goes on, without its files.
    await s.saveProject(song(`mine ${++saves}`))
  })
  const samples = new Map()
  for (const n of [1, 2, 3]) await page.strays.add(samples, 'loop', audio(n))
  await s.newSong()
  await page.strays.settle(samples, () => s.saveProject(song('set', [...samples.keys()].map((id) => ({ id })))))
  page.strays.drop(samples)
  for (const id of samples.keys()) {
    await preview.select(0)
    await preview.select(id)
  }
  assert.deepEqual(reports, [])
  assert.deepEqual(heard, [1, 1, 1, 2, 1, 2, 1, 2, 3, 1, 2, 3])
})

test('an import that is stopped leaves nothing, except what the open song uses', async () => {
  pageStorage()
  const env = browser()
  let s = await env.open()
  await s.saveProject(song('mine'))
  const { strays, shown, used } = importer(s)
  const samples = new Map()
  const end = s.importing('Harbour.als')
  const [first, second, third] = [await strays.add(samples, 'a', audio(1)), await strays.add(samples, 'b', audio(2)), await strays.add(samples, 'c', audio(3))]
  // One was used and saved, one was used since, and one only heard.
  used.add(first).add(second)
  await s.saveProject(song('mine', [{ id: first }]))
  end()
  strays.drop(samples)
  assert.deepEqual([...shown], [first, second])
  await s.saveProject(song('mine', [{ id: first }, { id: second }]))
  assert.equal(await s.sample(third), undefined)
  s = await env.open()
  assert.deepEqual([await s.sample(first), await s.sample(second), await s.sample(third)], [audio(1), audio(2), undefined])
  assert.deepEqual([env.audioCount(), env.songCount(), s.cutOff()], [2, 1, { name: undefined, lost: [] }])
})

test('audio that is only held can be read in ranges, as for stretching a clip that is tried', async () => {
  const s = await browser().open()
  s.hold(1, { rate: 48000, channels: [Float32Array.of(1, 2, 3, 4)] })
  assert.deepEqual(await s.sampleInfo(1), { rate: 48000, channels: 1, frames: 4 })
  assert.deepEqual(await s.sampleRange(1, 1, 2), { rate: 48000, channels: [Float32Array.of(2, 3)] })
})

test('audio of an import that the song uses again after an undo is stored again', async () => {
  const env = browser()
  const s = await env.open()
  s.hold(1, audio(1))
  for (const samples of [[{ id: 1 }], [], [{ id: 1 }]]) await s.saveProject(song('mine', samples))
  s.letGo(1)
  assert.deepEqual(await (await env.open()).sample(1), audio(1))
})

test('a page that closes at any moment of an import leaves the old song, says so once, or has the whole new one', async () => {
  let outcomes = ''
  for (let crash = 1; !outcomes.endsWith('new'); crash++) {
    pageStorage()
    const env = browser()
    let s = await env.open()
    await s.putSample(1, audio(9))
    await s.saveProject(song('mine', [{ id: 1 }]))
    s.importing('Harbour.als')
    const { strays } = importer(s)
    const samples = new Map()
    env.crash = crash
    for (const n of [1, 2]) await strays.add(samples, 'loop', audio(n))
    const set = song('set', [...samples.keys()].map((id) => ({ id })))
    let saved
    await s.newSong().then(() => strays.settle(samples, async () => {
      saved ??= await s.saveProject(set)
      // The page is gone by now, so nothing else of it runs.
      env.crash = saved ? Infinity : 0
      return true
    })).catch(() => {})
    env.crash = Infinity
    s = await env.open()
    assert.deepEqual(await s.project(), saved ? set : song('mine', [{ id: 1 }]))
    assert.equal(env.songCount(), saved ? 2 : 1)
    assert.equal(env.audioCount(), saved ? 3 : 1)
    if (saved) for (const [id, sample] of samples) assert.deepEqual(await s.sample(id), sample)
    else {
      assert.equal(s.cutOff().name, 'Harbour.als')
      assert.equal((await env.open()).cutOff().name, undefined)
    }
    outcomes += saved ? 'new' : 'old '
  }
  assert.ok(outcomes.startsWith('old old '))
})

test('no room for all of an import keeps what fits, and the rest until the page closes', async () => {
  const env = browser()
  const s = await env.open()
  await s.saveProject(song('mine'))
  const { strays } = importer(s)
  const samples = new Map()
  const ids = [await strays.add(samples, 'a', audio(1)), await strays.add(samples, 'b', audio(2))]
  await s.newSong()
  // The song together with its audio, and then the first file.
  env.quota = 2
  const set = song('set', ids.map((id) => ({ id })))
  await strays.settle(samples, () => s.saveProject(set))
  strays.drop(samples)
  assert.deepEqual([await s.sample(ids[0]), await s.sample(ids[1])], [audio(1), audio(2)])
  assert.match(env.messages.join(' '), /no storage space left/)
  const next = await env.open()
  assert.deepEqual(await next.project(), set)
  assert.deepEqual([await next.sample(ids[0]), await next.sample(ids[1])], [audio(1), audio(2)])
})

test('the next page knows which audio the last one could not store', async () => {
  pageStorage()
  const env = browser()
  let s = await env.open()
  await s.putSample(1, audio(1))
  // The audio of 2 was lost long ago.
  await s.saveProject(song('mine', [{ id: 1 }, { id: 2 }]))
  s.leave(song('mine', [{ id: 1 }, { id: 2 }, { id: 3 }]))
  s = await env.open()
  assert.deepEqual(s.cutOff().lost, [3])
  assert.deepEqual((await env.open()).cutOff().lost, [])
})

test('a recording made while a project file is being stored stays in the song before, and out of the new one', async () => {
  const env = browser()
  let s = await env.open()
  await s.putSample(1, audio(1))
  await s.saveProject(song('mine', [{ id: 1 }]))
  const late = song('mine, and a take', [{ id: 1 }, { id: 2 }])
  let putting
  const progress = (count) => { if (count === 1) putting = s.putSample(2, audio(7)) }
  const file = song('file', [{ id: 1 }, { id: 2 }])
  assert.equal(await s.openProject(file, new Map([[1, audio(5)], [2, audio(6)]]), progress, () => late), true)
  await putting
  await s.saveProject(song('file, changed', [{ id: 1 }, { id: 2 }]))
  s = await env.open()
  assert.deepEqual([await s.sample(1), await s.sample(2)], [audio(5), audio(6)])
  await s.openSong(1)
  assert.deepEqual(await s.project(), late)
  assert.deepEqual([await s.sample(1), await s.sample(2)], [audio(1), audio(7)])
  assert.equal(env.audioCount(), 4)
})

test('a first recording made while a project file is being stored is kept in a version', async () => {
  const env = browser()
  let s = await env.open()
  const late = song('begun', [{ id: 1 }])
  let putting
  const progress = (count) => { if (count === 0) putting = s.putSample(1, audio(7)) }
  assert.equal(await s.openProject(song('file', [{ id: 1 }]), new Map([[1, audio(5)]]), progress, () => late), true)
  await putting
  await s.saveProject(song('file, changed', [{ id: 1 }]))
  s = await env.open()
  const version = (await s.versions()).at(-1)
  assert.deepEqual([await s.readVersion(version.id), await s.sample(1, version.id), await s.sample(1)], [late, audio(7), audio(5)])
})

test('a recording is kept when the project file could not be stored', async () => {
  const env = browser()
  const s = await env.open()
  await s.saveProject(song('mine'))
  const progress = () => { s.putSample(1, audio(7)); env.quota = 1 }
  assert.equal(await s.openProject(song('file', [{ id: 1 }]), new Map([[1, audio(5)]]), progress), false)
  await s.saveProject(song('mine', [{ id: 1 }]))
  assert.deepEqual(await (await env.open()).sample(1), audio(7))
})

test('a second tab that opens a project file leaves the song of the first alone', async () => {
  const env = browser()
  const s = await env.open()
  await s.saveProject(song('mine'))
  env.owner = false
  const other = await env.open()
  env.owner = true
  assert.equal(await other.openProject(song('file'), new Map(), undefined, () => song('of the second tab')), true)
  await other.openSong(1)
  assert.deepEqual(await other.project(), song('mine'))
})

test('portable plugin audio is scoped to its song, copied and removed with it', async () => {
  const s = await browser().open()
  await s.saveProject(song('first'))
  const first = s.song()
  const records = [{ key: 'abc', data: Uint8Array.of(1, 2) }]
  assert.ok(await s.openProject(song('second'), new Map(), undefined, undefined, records))
  const second = s.song()
  assert.deepEqual(await s.pluginSounds(), records)
  assert.equal(await s.pluginSounds(first), undefined)
  await s.keepPluginSounds(second, (old) => [...old, { key: 'def' }])
  await s.copySong(second)
  const other = (await s.songs()).find(({ id }) => id !== first && id !== second)
  assert.equal((await s.pluginSounds(other.id)).length, 2)
  await s.deleteSong(other.id)
  assert.equal(await s.pluginSounds(other.id), undefined)
})

// The panel "Space".

/** Locks as browsers have them, between the pages of one test. `closeAll` is what the end of a page does. */
function realLocks() {
  const held = []
  const waiting = []
  const free = ({ name, mode }) => !held.some((x) => x.name === name && (x.mode !== 'shared' || mode !== 'shared'))
  const next = () => { for (const x of [...waiting]) if (free(x)) { waiting.splice(waiting.indexOf(x), 1); x.start() } }
  const manager = (page) => ({
    request(name, options, work) {
      const { mode = 'exclusive', ifAvailable, signal } = options
      return new Promise((resolve, reject) => {
        const x = { name, mode, page, start() {
          held.push(x)
          const end = () => { if (held.includes(x)) held.splice(held.indexOf(x), 1); next() }
          Promise.resolve(work({ name, mode })).finally(end).then(resolve, reject)
        } }
        if (free(x)) return x.start()
        if (ifAvailable) return Promise.resolve(work(null)).then(resolve, reject)
        waiting.push(x)
        signal?.addEventListener('abort', () => { if (waiting.includes(x)) { waiting.splice(waiting.indexOf(x), 1); reject(signal.reason) } })
      })
    },
  })
  return {
    /** What the next `openStore` sees. */
    page(name) { Object.defineProperty(globalThis, 'navigator', { value: { locks: manager(name) }, configurable: true }) },
    close(name) {
      for (const x of [...held]) if (x.page === name) held.splice(held.indexOf(x), 1)
      next()
    },
  }
}

const RATE = 48000
const tone = (n, frames = 1000, channels = 1) => ({ rate: RATE, channels: Array.from({ length: channels }, () => new Float32Array(frames).fill(n)) })
/** A song that plays the recordings `used`, with `frozen` tracks, `loose` files and `[id, recording]` in `stretched`. */
function full(name, { used = [], frozen = [], loose = [], stretched = [] } = {}) {
  const project = {
    name, bpm: 120,
    tracks: [{ id: 1 }, ...frozen.map((sample, i) => ({ id: 2 + i, frozen: { sample } }))],
    clips: used.map((sample) => ({ sample, start: 6, dur: 2 })),
  }
  const samples = [...used, ...frozen, ...loose].map((id) => ({ id, frames: 1000, channels: 1 }))
  return new TextEncoder().encode(JSON.stringify({ version: 1, renders: stretched.map(([id, sample]) => ({ id, sample, frames: 1000 })), project, samples }))
}
async function put(s, name, parts) {
  const ids = [...(parts.used ?? []), ...(parts.frozen ?? []), ...(parts.loose ?? []), ...(parts.stretched ?? []).map(([id]) => id)]
  for (const id of ids) if (!s.has(id)) await s.putSample(id, tone(id / 100))
  assert.equal(await s.saveProject(full(name, parts)), true)
}
/** The bytes in the database, counted without the code under test. */
function really({ samples, project, versions }) {
  let sum = 0
  const walk = (x) => {
    if (ArrayBuffer.isView(x)) sum += x.byteLength
    else if (x && typeof x === 'object') for (const y of Object.values(x)) walk(y)
  }
  for (const x of samples.values()) walk(x)
  for (const x of versions.values()) walk(x)
  for (const [key, x] of project) if (/^current/.test(key)) walk(x)
  return sum
}
const counted = ({ songs, shared, other }) =>
  songs.reduce((sum, x) => sum + x.project + x.recordings + x.frozen + x.unused + x.stretched + x.versions, shared + other)

test('the space of all songs adds up to what is stored, by kind and with shared recordings once', async () => {
  const env = browser()
  const s = await env.open()
  // In pieces, and in stereo.
  await s.putSample(1, tone(0.1, (1 << 19) + 77, 2))
  await put(s, 'first', { used: [1, 2], frozen: [3], loose: [4, 5], stretched: [[6, 2]] })
  await s.keepVersion('mine')
  await put(s, 'first', { used: [1], frozen: [3], loose: [4] })
  await s.keepVersion()
  await s.copySong(1)
  await s.newSong()
  await put(s, 'second', { used: [1], stretched: [[7, 1]] })
  await s.rescue.begin({ at: 0, track: 1 })
  await s.rescue.piece(0, [Float32Array.of(1, 2, 3)])
  const found = await s.space()
  assert.equal(counted(found), really(env.stored()))
  const [first, copy, second] = found.songs
  const long = 2 * 4 * ((1 << 19) + 77)
  assert.equal(found.shared, long + 5 * 4000, 'all six, since the copy has the version too')
  assert.deepEqual([first.shared, copy.shared, second.shared], [found.shared, found.shared, 0])
  assert.deepEqual([first.recordings, first.frozen, first.unused, first.stretched, first.unnamed], [0, 0, 0, 0, 1])
  assert.deepEqual([second.recordings, second.stretched], [4000, 4000])
  assert.equal(found.other, 12)
  assert.equal(found.open, second.id)
  // And from scratch, as the next page counts it.
  assert.equal(counted(await (await env.open()).space()), really(env.stored()))
})

test('deleting earlier versions keeps named ones, shared recordings and all that undo can bring back', async () => {
  const env = browser()
  const s = await env.open()
  // 1 is only in a version without a name, 2 also in a copy, 3 also in a named version and 4 is what undo needs.
  await put(s, 'one', { used: [2] })
  // A copy takes the versions along, so it is made before there are any.
  await s.copySong(1)
  await s.keepVersion()
  await put(s, 'one', { used: [1] })
  await s.keepVersion()
  await put(s, 'one', { used: [3] })
  const mine = await s.keepVersion('mine')
  await put(s, 'one', { used: [5], loose: [4] })
  await s.keepVersion()
  // Not in a saved song yet.
  await s.putSample(6, tone(0.06))
  await s.makeRoom(1, 'versions')
  assert.deepEqual((await s.versions()).map(({ name }) => name), ['mine'])
  const [, copy] = (await s.songs()).map(({ id }) => id).sort()
  assert.deepEqual((await s.wholeSong(copy)).samples.get(2), tone(0.02))
  assert.deepEqual(await s.sample(3, mine), tone(0.03))
  for (const id of [4, 5, 6]) assert.deepEqual(await s.sample(id), tone(id / 100))
  assert.equal(env.audioCount(), 5)
  assert.equal(await s.saveProject(full('one', { used: [4, 5, 6] })), true)
  assert.equal(await s.restoreVersion(mine), true)
  assert.deepEqual(await s.sample(3), tone(0.03))
  // The copy loses nothing by the end of the first song.
  await s.openSong(copy)
  await s.deleteSong(1)
  assert.deepEqual(await s.sample(2), tone(0.02))
})

test('making room leaves the variants of a song alone, with their recordings and stretched sound', async () => {
  const env = browser()
  const s = await env.open()
  await put(s, 'one', { used: [1], stretched: [[2, 1]] })
  await s.tryVariant('Fast')
  await put(s, 'one', { used: [3] })
  await s.keepVersion()
  const look = async () => {
    const { active, others } = await s.variants()
    assert.deepEqual([active, others.map(({ name }) => name)], ['Fast', ['Original']])
    for (const id of [1, 2]) assert.deepEqual(await s.sample(id, others[0].id), tone(id / 100))
    return others[0].id
  }
  for (const what of ['versions', 'stretched']) await s.makeRoom(1, what)
  const original = await look()
  assert.equal((await s.space()).songs[0].unnamed, 0)
  // The same from another song.
  await s.newSong()
  await put(s, 'two', { used: [1] })
  for (const what of ['versions', 'stretched']) await s.makeRoom(1, what)
  await s.openSong(1)
  assert.equal(await look(), original)
  assert.equal(await s.switchVariant(original), true)
  assert.deepEqual([await s.sample(1), await s.sample(2)], [tone(0.01), tone(0.02)])
})

test('stretched sound goes only if its recording is there, and never from under the song that plays', async () => {
  const env = browser()
  const s = await env.open()
  await put(s, 'one', { used: [1], stretched: [[2, 1]] })
  await s.keepVersion()
  await put(s, 'one', { used: [1], stretched: [[3, 1]] })
  await s.keepVersion('mine')
  await s.makeRoom(1, 'stretched')
  assert.equal(await s.sample(2, (await s.versions())[1].id), undefined)
  assert.deepEqual(await s.sample(3), tone(0.03), 'the open song keeps it')
  assert.deepEqual(await s.sample(3, (await s.versions())[0].id), tone(0.03))
  assert.equal((await s.versions()).length, 2)
  assert.deepEqual(await s.sample(1, (await s.versions())[1].id), tone(0.01))
  // Of a song that is not open, all of it goes. A copy still has its own.
  await s.copySong(1)
  await s.newSong()
  await put(s, 'other', { used: [1] })
  await s.makeRoom(1, 'stretched')
  const copy = (await s.songs()).find(({ name }) => name === 'one copy').id
  await s.openSong(copy)
  assert.deepEqual(await s.sample(3), tone(0.03))
  await s.openSong(1)
  assert.equal(s.has(3), false)
  assert.deepEqual(await s.sample(1), tone(0.01))
  // Without its recording it could not be made again.
  await s.openSong(copy)
  for (const key of env.stored().samples.keys()) if (String(key).endsWith(':1')) env.stored().samples.delete(key)
  await s.openSong(1)
  const count = env.audioCount()
  await (await env.open(1)).makeRoom(copy, 'stretched')
  assert.equal(env.audioCount(), count)
})

test('a whole song has its finished stretches on request, and a deleted one is no missing recording', async () => {
  const s = await browser().open()
  await put(s, 'first', { used: [1, 2] })
  await s.newSong()
  await put(s, 'one', { used: [1], stretched: [[2, 1]] })
  const id = s.song()
  const read = () => s.wholeSong(id, undefined, undefined, { includeRenders: true })
  assert.deepEqual((await read()).samples.get(2), tone(0.02))
  await s.newSong()
  await s.makeRoom(id, 'stretched')
  const { samples, missing } = await read()
  assert.deepEqual([[...samples.keys()], missing], [[1], 0])
})

test('a full disk, and a page that closes at any moment, leave everything or make the room', async () => {
  const build = async (env) => {
    const s = await env.open()
    await put(s, 'one', { used: [1], stretched: [[2, 1]] })
    await s.keepVersion()
    await put(s, 'one', { used: [3] })
    await s.newSong()
    await put(s, 'two', { used: [4], stretched: [[5, 4]] })
    await s.keepVersion()
    await put(s, 'two', { used: [6] })
    return s
  }
  for (const [song, what] of [[1, 'versions'], [2, 'versions'], [1, 'stretched'], [2, 'stretched']]) {
    const env = browser()
    const s = await build(env)
    const before = structuredClone(env.stored())
    env.quota = 100
    await assert.rejects(s.makeRoom(song, what), { name: 'QuotaExceededError' })
    assert.deepEqual(env.stored(), before)
    env.quota = 0
    await s.makeRoom(song, what)
    assert.ok(env.audioCount() < before.samples.size)
    const after = env.stored().samples.size
    let done = false
    for (let step = 1; !done; step++) {
      const again = browser(structuredClone(before))
      const page = await again.open(2)
      const start = structuredClone(again.stored())
      again.crash = step
      done = await page.makeRoom(song, what).then(() => true, () => false)
      again.crash = Infinity
      if (done) assert.equal(again.audioCount(), after)
      else assert.deepEqual(again.stored(), start)
      const next = await again.open(2)
      assert.deepEqual(await next.sample(6), tone(0.06))
      await next.openSong(1)
      assert.deepEqual(await next.sample(3), tone(0.03))
    }
  }
})

test('nothing is deleted from a song that another window has open, to write or only to read', async (t) => {
  const env = browser()
  const locks = realLocks()
  locks.page('a')
  const a = await env.open()
  await put(a, 'one', { used: [1], stretched: [[2, 1]] })
  await a.keepVersion()
  await put(a, 'one', { used: [3] })
  await a.newSong()
  await put(a, 'two', { used: [4] })
  const two = a.song()
  // The second window has the first song to itself.
  locks.page('b')
  const b = await env.open(1)
  assert.equal(b.writable(), true)
  const inUse = /open in another tab/
  // The time limit of a lock does not keep Node running.
  const alive = setInterval(() => {}, 1000)
  t.after(() => clearInterval(alive))
  locks.page('a')
  for (const what of ['versions', 'stretched']) await assert.rejects(a.makeRoom(1, what), inUse)
  assert.deepEqual(await b.sample(1, (await b.versions()).at(-1).id), tone(0.01))
  // A third one can only read it. It counts as well, also once the writer has closed.
  locks.page('c')
  const c = await env.open(1)
  assert.equal(c.writable(), false)
  locks.page('b')
  await assert.rejects(b.makeRoom(1, 'versions'), inUse)
  await assert.rejects(b.alone(() => assert.fail('not alone')), inUse)
  await assert.rejects(c.makeRoom(1, 'versions'), inUse)
  await assert.rejects(c.alone(() => assert.fail('cannot write')), inUse)
  locks.close('b')
  locks.page('a')
  await assert.rejects(a.makeRoom(1, 'versions'), inUse)
  assert.equal(await a.deleteSong(1), false)
  assert.deepEqual(await c.sample(1, (await c.versions()).at(-1).id), tone(0.01))
  assert.deepEqual(await c.sample(3), tone(0.03))
  // Its own song is free all the time, and the other one in the end.
  assert.equal(await a.alone(() => 'alone'), 'alone')
  await a.makeRoom(two, 'versions')
  locks.close('c')
  await a.makeRoom(1, 'versions')
  assert.equal(env.audioCount(), 2)
})

test('a song that was cut off, or a browser without locks, is left alone', async () => {
  const env = browser()
  globalThis.localStorage = { values: new Map(), getItem(key) { return this.values.get(key) ?? null }, setItem(key, x) { this.values.set(key, x) }, removeItem(key) { this.values.delete(key) } }
  try {
    const s = await env.open()
    await put(s, 'one', { used: [1] })
    await s.keepVersion()
    await put(s, 'one', { used: [2] })
    s.leave(full('one', { used: [2], loose: [1] }))
    await s.newSong()
    await put(s, 'two', { used: [3] })
    await assert.rejects(s.makeRoom(1, 'versions'), /not closed properly/)
    assert.equal(env.audioCount(), 3)
    localStorage.values.clear()
    Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true })
    await assert.rejects(s.makeRoom(1, 'versions'), /nothing was deleted/)
    assert.equal(env.audioCount(), 3)
  } finally {
    delete globalThis.localStorage
  }
})

test('random work in several songs never loses a recording that a song or a kept version has', async () => {
  let seed = 469
  const roll = (n) => (seed = (seed * 48271) % 2147483647) % n
  const env = browser()
  const s = await env.open()
  let next = 1
  for (let step = 0; step < 150; step++) {
    const songs = await s.songs()
    const any = songs[roll(songs.length || 1)]?.id
    const what = roll(9)
    if (what < 3) {
      const last = await s.project()
      const old = last ? [...JSON.parse(new TextDecoder().decode(last)).samples.map(({ id }) => id)].filter(() => roll(3)) : []
      next = Math.max(next, 1)
      const [recording, stretched] = [next++, next++]
      await put(s, 'x', { used: [...old, recording], stretched: [[stretched, recording]] })
    } else if (what === 3) await s.keepVersion(roll(2) ? 'kept' : '')
    else if (what === 4 && any && songs.length < 6) await s.copySong(any)
    else if (what === 5 && any) await s.openSong(any)
    else if (what === 6 && songs.length < 6) await s.newSong()
    else if (any) await s.makeRoom(any, what === 7 ? 'versions' : 'stretched')
    if (step % 10) continue
    assert.equal(counted(await s.space()), really(env.stored()))
    const { project, samples, versions } = env.stored()
    for (const { id } of await s.songs()) {
      const bytes = project.get(id === 1 ? 'current' : `current:${id}`)
      if (!bytes) continue // an empty song that was never saved
      const json = JSON.parse(new TextDecoder().decode(bytes))
      const history = project.get(id === 1 ? 'history' : `history:${id}`)
      for (const x of json.samples) assert.ok(samples.has(history.links.get(x.id)))
      for (const v of history.versions) {
        const saved = JSON.parse(new TextDecoder().decode(versions.get(id === 1 ? v.id : `${id}:${v.id}`)))
        for (const x of saved.samples) assert.ok(samples.has(v.links.get(x.id)))
      }
    }
  }
})

test('variants survive a reload and keep their own changes and recordings through a backup', async () => {
  const { backupSongs, readBackupSong } = await import('./song-variants.js')
  const { writeBackup, readBackup, readSong } = await import('./backup.js')
  const env = browser()
  let s = await env.open()
  const first = song('Song', [{ id: 1 }])
  await s.putSample(1, audio(1))
  await s.saveProject(first)
  await s.tryVariant('Second')
  assert.equal(env.audioCount(), 1)
  await s.putSample(1, audio(2))
  const second = song('Edited', [{ id: 1 }])
  await s.saveProject(second)
  s = await env.open()
  const { active, others: [original] } = await s.variants()
  assert.equal(active, 'Second')
  assert.equal(original.name, 'Original')
  assert.equal(await s.deleteVersion(original.id), false)
  assert.ok(await s.switchVariant(original.id))
  assert.deepEqual(await s.project(), first)
  assert.deepEqual(await s.sample(1), audio(1))
  await s.saveProject(song('Changed again'))
  for (const { id } of await s.versions()) await s.deleteVersion(id)
  const [other] = (await s.variants()).others
  assert.ok(await s.switchVariant(other.id))
  assert.deepEqual(await s.project(), second)
  assert.deepEqual(await s.sample(1), audio(2))
  assert.ok(await s.switchVariant((await s.variants()).others[0].id))
  assert.deepEqual(await s.project(), song('Changed again'))
  const parts = []
  await writeBackup({
    songs: await backupSongs(s), read: (id) => readBackupSong(s, id),
    open: async () => ({ most: Infinity, put: (bytes, at) => parts.push({ at, data: new Blob([bytes]) }), close() {}, abort: async () => {} }),
  })
  const backup = await readBackup(new Blob(parts.sort((a, b) => a.at - b.at).map((part) => part.data)))
  assert.ok(backup.complete)
  assert.deepEqual(backup.songs.map((row) => row.name), ['Changed again', 'Changed again — Second'])
  assert.deepEqual((await readSong(backup.songs[1])).samples.get(1), audio(2))
  await s.finishVariants()
  assert.deepEqual((await s.variants()).others, [])
  const [kept] = await s.versions()
  assert.equal(kept.name, 'Second')
  assert.deepEqual(await s.sample(1, kept.id), audio(2))
})

test('variants stop at four and a failed switch leaves every variant intact', async () => {
  const env = browser()
  const s = await env.open()
  await s.saveProject(song('first'))
  for (const name of ['Two', 'Three', 'Four']) await s.tryVariant(name)
  await assert.rejects(s.tryVariant('Five'), /Four/)
  await s.saveProject(song('last'))
  const before = await s.variants()
  env.quota = 1
  assert.equal(await s.switchVariant(before.others[0].id), false)
  assert.deepEqual(await s.variants(), before)
  assert.deepEqual(await s.project(), song('last'))
})

test('audio of a song can be read after another one was opened, until no song has it', async () => {
  const env = browser()
  const s = await env.open()
  await s.putSample(1, audio(1))
  await s.saveProject(song('first', [{ id: 1 }]))
  const first = s.song()
  const later = s.later([1, 9])
  assert.deepEqual([...later.keys()], [1])
  await s.newSong()
  // The same number stands for something else here.
  await s.putSample(1, audio(2))
  await s.saveProject(song('second', [{ id: 1 }]))
  assert.deepEqual(await later.get(1)(), audio(1))
  assert.equal(await s.deleteSong(first), true)
  assert.equal(await later.get(1)(), undefined)
})

test('audio for an export stays until it is done, whatever happens to the song', async () => {
  const env = browser()
  const s = await env.open()
  await s.putSample(1, audio(1))
  await s.saveProject(song('first', [{ id: 1 }]))
  // The second one is still on its way to the disk.
  s.putSample(2, audio(2))
  const lent = s.borrow([1, 2, 9])
  const again = s.borrow([1])
  await s.putSample(1, audio(3))
  await s.saveProject(song('changed', [{ id: 1 }]))
  await s.saveProject(song('empty'))
  await s.newSong()
  await s.saveProject(song('another'))
  again.done()
  await s.saveProject(song('another one'))
  assert.deepEqual([await lent.sample(1), await lent.sample(2), await lent.sample(9)], [audio(1), audio(2), undefined])
  lent.done()
  // What nobody needs goes with the next audio that a song lets go of.
  await s.putSample(5, audio(5))
  await s.saveProject(song('another one', [{ id: 5 }]))
  await s.saveProject(song('another one'))
  assert.equal(env.audioCount(), 0)
})

for (const same of [true, false]) {
  test(`a save while an imported file is compared leaves no sound missing, and the file is ${same ? 'the same' : 'another'}`, async () => {
    const env = browser()
    let s = await env.open()
    await s.putSample(1, audio(1))
    await s.saveProject(song('mine', [{ id: 1 }]))
    const list = [{ id: 1 }]
    let compared = 0
    const store = Object.assign(Object.create(s), {
      async isSame(...args) {
        const answer = await s.isSame(...args)
        // The automatic save. Then nothing else happens before the page is closed.
        assert.equal(await s.saveProject(song('mine', list)), true)
        compared++
        return answer
      },
    })
    const exports = { app_sampled_twin: (_, id, other) => other ? 0 : 1, app_import_recorded() {} }
    const { importFile } = mainParts(['importFile', 'storedTwin'], {
      store, ui: { exports, handle: 1, wake() {} }, resolveImportTempo: async () => 0, findTempo: null,
      async importSample(name, sample, begun = () => {}) {
        begun(2)
        list.push({ id: 2 })
        return 2
      },
    })
    const sample = { ...audio(same ? 1 : 2), recorded: same ? undefined : 7 }
    let shared = 0
    assert.equal(await importFile({ file: { name: 'Loop.wav' }, tags: {}, sample }, null, 0, { aborted: false }, () => shared++), 2)
    assert.deepEqual([compared, shared], [1, same ? 1 : 0])
    assert.equal(env.audioCount(), 2)
    s = await env.open()
    assert.deepEqual((await s.sample(2))?.channels, sample.channels)
    assert.deepEqual([...s.recorded()], same ? [] : [[2, 7]])
  })
}

test('a copy has all versions with their sound, and either song can be deleted', async () => {
  for (const [gone, stays] of [[1, 2], [2, 1]]) {
    const env = browser()
    let s = await env.open()
    await s.putSample(1, audio(1))
    await s.saveProject(song('first', [{ id: 1 }]))
    const first = await s.keepVersion('first take')
    // The same id with other audio, and audio that only an unnamed version has.
    env.now += 1000
    await s.putSample(1, audio(2))
    await s.saveProject(song('second', [{ id: 1 }]))
    const second = await s.keepVersion()
    env.now += 1000
    await s.putSample(2, audio(3))
    await s.saveProject(song('third', [{ id: 2 }]))
    const versions = await s.versions()
    const stored = env.audioCount()
    await s.copySong(1)
    assert.equal(env.audioCount(), stored)

    await s.openSong(stays)
    assert.equal(await s.deleteSong(gone), true)
    s = await env.open()
    assert.equal(s.song(), stays)
    assert.deepEqual(await s.sample(2), audio(3))
    // Opening the copy keeps it as it is now, too.
    assert.deepEqual((await s.versions()).filter(({ time }) => time < env.now), versions.filter(({ time }) => time < env.now))
    assert.deepEqual([await s.sample(1, first), await s.sample(1, second)], [audio(1), audio(2)])

    // New work must not write over what came along.
    env.now += 1000
    await s.putSample(1, audio(9))
    await s.saveProject(song('new', [{ id: 1 }]))
    await s.keepVersion('new')
    assert.equal(await s.restoreVersion(first), true)
    assert.deepEqual([await s.project(), await s.sample(1)], [song('first', [{ id: 1 }]), audio(1)])
    assert.deepEqual(await s.sample(1, second), audio(2))
    // The audio of a version goes with the last version that has it.
    await s.saveProject(song('empty'))
    for (const { id } of await s.versions()) assert.equal(await s.deleteVersion(id), true)
    assert.equal(env.audioCount(), 0)
    assert.deepEqual(env.messages, [])
  }
})

test('a page that closes or a disk that is full while copying leaves the songs as they were', async () => {
  for (const cause of ['crash', 'quota']) {
    let outcomes = ''
    for (let step = 1; step < 40 && !outcomes.endsWith('copied'); step++) {
      const env = browser()
      let s = await env.open()
      await s.putSample(1, audio(1))
      await s.saveProject(song('one', [{ id: 1 }]))
      const id = await s.keepVersion('kept')
      const before = await s.songs()
      if (cause === 'crash') env.crash = step
      else [env.quota, env.room] = [1, step - 1]
      await s.copySong(1).catch((error) => assert.match(error.message, cause === 'crash' ? /was not copied/ : /was not copied: the browser has no storage space left/))
      env.crash = Infinity
      env.quota = 0
      s = await env.open()
      const songs = await s.songs()
      const copied = songs.length === 2
      if (copied) assert.equal((await s.versionsOf(2)).length, 1)
      else {
        assert.deepEqual(songs, before)
        assert.deepEqual(await s.versionsOf(2), [])
      }
      assert.deepEqual([await s.project(), await s.sample(1), await s.sample(1, id)], [song('one', [{ id: 1 }]), audio(1), audio(1)])
      assert.equal(env.audioCount(), 1)
      outcomes += copied ? 'copied' : 'old '
    }
    assert.match(outcomes, /^(old )+copied$/)
  }
})

test('a name pins a version that was kept by itself, and without it making room takes it again', async () => {
  const env = browser()
  let s = await env.open()
  for (const name of ['one', 'two', 'three']) {
    env.now++
    await s.saveProject(song(name))
    await s.keepVersion()
  }
  const oldest = (await s.versions()).at(-1).id
  assert.equal(await s.nameVersion(oldest, '  before the bridge '), true)
  assert.equal(await s.nameVersion(99, 'none'), false)
  env.quota = 1
  await s.saveProject(song('latest'))
  assert.deepEqual((await s.versions()).map(({ name }) => name), ['', 'before the bridge'])
  env.now += 40 * 24 * 60 * 60 * 1000
  s = await env.open()
  assert.deepEqual((await s.versions()).filter(({ time }) => time < env.now - 1e9).map(({ id }) => id), [oldest])
  assert.equal(await s.nameVersion(oldest, ''), true)
  env.quota = 1
  await s.saveProject(song('later'))
  assert.equal((await s.versions()).some(({ id }) => id === oldest), false)
})

test('versions of a backup come in one by one, share their audio, and one without room leaves the others', async () => {
  const env = browser()
  let s = await env.open()
  assert.equal(await s.openProject(song('back', [{ id: 1 }]), new Map([[1, audio(1)]])), true)
  const old = env.now - 60 * 24 * 60 * 60 * 1000
  const add = (time, name, samples, shared) => s.addVersion({ time, name, json: song(`at ${time}`, [{ id: 1 }, { id: 2 }]), samples, shared })
  const newer = await add(old, '', new Map([[2, audio(2)]]), [[1, 0, 1]])
  // Its sample 1 is what 2 is in the version before.
  const older = await add(old - 1000 * 60 * 60 * 24, 'named', new Map([[2, audio(3)]]), [[1, newer, 2]])
  assert.equal(env.audioCount(), 3)
  env.quota = Infinity
  await assert.rejects(add(old - 2, '', new Map([[1, audio(7)], [2, audio(8)]]), []), /no storage space left/)
  env.quota = 0
  assert.equal(env.audioCount(), 3)
  // Two months old, but not thinned out as soon as the song opens.
  s = await env.open()
  env.now += 60 * 60 * 1000 * 2
  await s.keepVersion('today')
  assert.deepEqual((await s.versions()).slice(-2).map(({ id, time, name }) => [id, time, name]), [[newer, old, ''], [older, old - 86400000, 'named']])
  assert.deepEqual([await s.sample(1, newer), await s.sample(2, newer), await s.sample(1, older), await s.sample(2, older)], [audio(1), audio(2), audio(2), audio(3)])
  env.now += 31 * 24 * 60 * 60 * 1000
  await s.saveProject(song('changed', [{ id: 1 }]))
  assert.deepEqual((await s.versions()).filter(({ time }) => time <= old).map(({ id }) => id), [older])
})

test('bringing back an empty song between two others counts only rows kept and offers none again', async () => {
  const store = await browser().open()
  const rows = ['First', 'Empty', 'Last'].map((name, id) => ({ id, name, changed: 1000 + id, seconds: id === 1 ? 0 : 5 }))
  const empty = new TextEncoder().encode(JSON.stringify({ version: 1, project: { name: 'Empty', bpm: 120, tracks: [], clips: [] }, samples: [] }))
  const parts = []
  await writeBackup({
    songs: rows, read: async id => ({ json: id === 1 ? empty : song(rows[id].name), samples: new Map(), missing: 0 }),
    open: async () => ({ most: Infinity, put: async (data, at) => void parts.push({ at, data: new Blob([data]) }), close() {}, abort() {} }),
  })
  const backup = new Blob(parts.sort((a, b) => a.at - b.at).map(part => part.data))
  const { songs } = await readBackup(backup)
  const { bringBack } = mainParts(['bringBack'], {
    store, readSong, broughtSummary, setState, putInFolder, checkProject: (_, data) => data,
    switchSong: enter => enter(), bringVersions: async () => '', replaceSong() {},
  })
  const choice = { songs: songs.map(song => ({ song })), all: songs, templates: [] }
  const { text, now } = await bringBack(choice, () => {}, new AbortController().signal)
  assert.equal(now.length, 3, text)
  assert.ok(text.startsWith(`Brought back ${now.length} of 3 songs.`))
  const matched = new Set()
  assert.deepEqual((await readBackup(backup)).songs.filter(song => !alreadyHere(now, song, matched)), [])
})

test('a backup counts the versions whose data cannot be read', async () => {
  const env = browser()
  const s = await env.open()
  for (const name of ['one', 'two', 'three']) {
    await put(s, name, { used: [1] })
    await s.keepVersion(name)
  }
  const [, two, one] = await s.versions()
  env.stored().versions.set(two.id, Uint8Array.of(255))
  env.stored().versions.delete(one.id)
  const parts = []
  const { saved, versions, lost } = await writeBackup({
    songs: await s.songs(), read: s.wholeSong, history: { versions: s.versionsOf, audio: s.audio }, settings: {},
    open: async () => ({ most: Infinity, put: async (data) => void parts.push(new Blob([data])), close() {}, async abort() {} }),
  })
  assert.deepEqual([saved, versions, lost], [1, 1, 2])
  const { complete, songs } = await readBackup(new Blob(parts))
  assert.deepEqual([complete, songs[0].versions.map(({ name }) => name)], [true, ['three']])
})

const kept = (text) => new TextEncoder().encode(JSON.stringify({ undos: [{ sample: 2 }], text }))
const stepsOf = (env, id = 1) => env.stored().project.get(id === 1 ? 'steps' : `steps:${id}`)

test('undo steps come back with exactly the song they were saved with, in every song', async () => {
  const env = browser()
  let s = await env.open()
  assert.equal(await s.steps(), undefined)
  await s.putSample(1, audio(1))
  await s.putSample(2, audio(2))
  await s.saveProject(song('a', [{ id: 1 }, { id: 2 }, { id: 3 }]), undefined, kept('a'))
  // The third was never stored.
  assert.deepEqual(await s.steps(), { json: kept('a'), there: Uint32Array.of(1, 2) })
  // One that no clip needs any more, but a step does, is not unused.
  assert.equal((await s.space()).songs[0].unused, 4)
  await s.newSong()
  await s.saveProject(song('b'), undefined, kept('b'))
  assert.deepEqual((await s.steps()).json, kept('b'))
  await s.openSong(1)
  assert.deepEqual((await s.steps()).json, kept('a'))
  s = await env.open(2)
  assert.deepEqual((await s.steps()).json, kept('b'))
  // The song did not change, but what undo does has.
  await s.saveProject(song('b'), undefined, kept('b, undone'))
  assert.deepEqual((await s.steps()).json, kept('b, undone'))
  await s.saveProject(song('b'), undefined, new Uint8Array(0))
  assert.equal(await s.steps(), undefined)
  assert.equal(stepsOf(env, 2), undefined)

  // Not in a copy, and gone with the song.
  await s.copySong(1)
  assert.ok(stepsOf(env) && !stepsOf(env, 3))
  assert.equal(await s.deleteSong(1), true)
  assert.equal(stepsOf(env), undefined)
  assert.deepEqual(env.messages, [])
})

test('steps of another state or damaged ones are left out, and the song opens', async () => {
  const env = browser()
  let s = await env.open()
  await s.saveProject(song('old'), undefined, kept('old'))
  // They are written after the save has answered.
  await s.versions()
  const old = stepsOf(env)
  await s.saveProject(song('new'))
  assert.deepEqual(stepsOf(env), old, 'as if the page had closed between the two')
  assert.equal(await s.steps(), undefined)
  for (const damage of [(x) => (x.json[5] ^= 1), (x) => (x.json = x.json.slice(1)), (x) => (x.seal = ''), (x) => delete x.json, (x) => (x.json = 'text')]) {
    await s.saveProject(song('new'), undefined, kept('new'))
    await s.versions()
    damage(stepsOf(env))
    s = await env.open()
    assert.equal(await s.steps(), undefined, String(damage))
    assert.deepEqual(await s.project(), song('new'))
  }
  // A version from before takes the place of the song, whose steps are not its own.
  await s.saveProject(song('new'), undefined, kept('new'))
  const id = await s.keepVersion('mine')
  await s.saveProject(song('newer'), undefined, kept('newer'))
  await s.restoreVersion(id)
  assert.equal(await s.steps(), undefined)
})

test('steps are left out when other recordings lie behind the same ids of the same song', async () => {
  const env = browser()
  let s = await env.open()
  const bytes = song('same', [{ id: 1 }, { id: 2 }])
  await s.putSample(1, audio(1))
  await s.putSample(2, audio(2))
  await s.saveProject(bytes)
  const first = await s.keepVersion('first')
  await s.putSample(2, audio(3))
  await s.saveProject(bytes, undefined, kept('second'))
  assert.deepEqual((await s.steps()).json, kept('second'))
  assert.equal(await s.restoreVersion(first), true)
  s = await env.open()
  assert.deepEqual([await s.project(), await s.sample(2)], [bytes, audio(2)])
  assert.equal(await s.steps(), undefined)
  // Nor do they keep a recording from being unused.
  assert.equal((await s.space()).songs[0].unused, 8)
})

test('steps that an interrupted save left behind do not hide unused recordings', async () => {
  const env = browser()
  const s = await env.open()
  await s.putSample(2, audio(2))
  await s.saveProject(song('old', [{ id: 2 }]), undefined, kept('old'))
  // They are written after the save has answered.
  await s.steps()
  assert.equal((await s.space()).songs[0].unused, 0)
  await s.saveProject(song('new', [{ id: 2 }]))
  assert.ok(stepsOf(env), 'as if the page had closed before the new steps')
  assert.equal((await s.space()).songs[0].unused, 4)
})

test('closing after any request leaves a song with its own steps, the new ones or those from before', async () => {
  let seen = new Set()
  for (let step = 1; step < 40; step++) {
    const env = browser()
    const s = await env.open()
    await s.putSample(2, audio(2))
    await s.saveProject(song('first', [{ id: 2 }]), undefined, kept('first'))
    await s.steps()
    env.crash = step
    const saved = await s.saveProject(song('second', [{ id: 2 }]), undefined, kept('second'))
    await s.versions()
    const crashed = env.crash <= 0
    env.crash = Infinity
    const next = await env.open()
    const [json, steps] = [await next.project(), await next.steps()]
    const name = JSON.parse(new TextDecoder().decode(json)).project.name
    assert.equal(name, saved ? 'second' : 'first', `step ${step}`)
    assert.deepEqual(steps?.json, kept(name), `step ${step}`)
    assert.deepEqual(await next.sample(2), audio(2))
    seen.add(`${name} ${!!steps}`)
    if (!crashed) break
  }
  assert.deepEqual(seen, new Set(['first true', 'second true']))
})

test('without room, steps go before anything else, and failing to keep them is no error', async () => {
  const env = browser()
  const s = await env.open()
  await s.saveProject(song('first'), undefined, kept('first'))
  await s.keepVersion()
  assert.ok(stepsOf(env))
  env.quota = 1
  assert.equal(await s.saveProject(song('second')), true)
  assert.equal(stepsOf(env), undefined)
  assert.equal((await s.versions()).length, 1)
  assert.deepEqual(env.messages, [])
  // Only the steps do not fit.
  env.room = 4
  env.quota = 1
  assert.equal(await s.saveProject(song('third'), undefined, kept('third')), true)
  assert.equal(await s.steps(), undefined)
  assert.equal(env.quota, 0, 'the disk was full once')
  assert.equal((await s.versions()).length, 1)
  assert.deepEqual([await s.project(), env.messages], [song('third'), []])
})

test('steps come along when a page closes before its last change is stored, the nearest ones if there is little room', async () => {
  const stored = new Map()
  let most = Infinity
  globalThis.localStorage = {
    getItem: (key) => stored.get(key) ?? null, removeItem: (key) => stored.delete(key),
    setItem(key, text) {
      if (text.length > most) throw new DOMException('full', 'QuotaExceededError')
      stored.set(key, text)
    },
  }
  const many = (n) => encodeSteps({ version: 1, undos: Array.from({ length: n }, (_, i) => ({ name: `step ${i}` })), redos: [], lists: [], texts: [] })
  const env = browser()
  let s = await env.open()
  await s.saveProject(song('first'), undefined, many(1))
  s.leave(song('last'), undefined, many(40))
  s = await env.open()
  assert.deepEqual([await s.project(), (await s.steps()).json, stored.size], [song('last'), many(40), 0])
  most = 400
  s.leave(song('later'), undefined, many(40))
  s = await env.open()
  assert.deepEqual([await s.project(), (await s.steps()).json], [song('later'), many(10)])
  // Those of another song, as an older page would leave them, are not used.
  s.leave(song('mine'), undefined, many(2))
  stored.set('bloodline.left', new TextDecoder().decode(song('other')))
  s = await env.open()
  assert.deepEqual([await s.project(), await s.steps()], [song('other'), undefined])
  delete globalThis.localStorage
})
const encodeSteps = (value) => new TextEncoder().encode(JSON.stringify(value))

test('what can be made again makes room for a recording under way, the videos last', async () => {
  const env = browser()
  const gone = []
  // Each takes away what is there once.
  const way = (name) => async () => !gone.includes(name) && !!gone.push(name)
  const s = await env.open(undefined, { dropSounds: way('sounds'), dropVideos: way('videos') })
  await s.saveProject(song('other'), undefined, kept('other'))
  await s.newSong()
  await s.saveProject(song('open'), undefined, kept('open'))
  await s.rescue.begin({ at: 0, track: 1 })
  env.quota = 1
  await s.rescue.piece(0, [Float32Array.of(1)])
  assert.deepEqual([gone, !!stepsOf(env), !!stepsOf(env, 2)], [['sounds'], true, true])
  env.quota = 1
  await s.rescue.piece(1, [Float32Array.of(2)])
  assert.deepEqual([gone, stepsOf(env), stepsOf(env, 2), env.messages], [['sounds'], undefined, undefined, []])
  env.quota = 1
  await s.rescue.piece(2, [Float32Array.of(3)])
  assert.deepEqual(gone, ['sounds', 'videos'])
  assert.match(env.messages.join(), /^Storage is running low. Removed the videos/)
  // Now nothing is left to give.
  env.quota = 1
  await s.rescue.piece(3, [Float32Array.of(4)])
  assert.match(env.messages[1], /The recording goes on, but a crash would lose it: the browser has no storage space left/)
  const again = await env.open(2)
  assert.equal((await again.rescue.read()).end, 3)
  assert.deepEqual(await again.project(), song('open'))
})

test('what is stored beside the songs makes room as they do', async () => {
  const env = browser()
  const s = await env.open(undefined, { dropSounds: async () => true })
  let tries = 0
  const write = async () => {
    if (!tries++) throw new DOMException('full', 'QuotaExceededError')
    return 'kept'
  }
  assert.deepEqual([await s.squeeze(write), tries], ['kept', 2])
})

test('a long recording is whole when the disk was full at its first, a middle or its last write', async () => {
  const frames = 3 * (1 << 19) + 5
  const long = { rate: 48000, channels: [Float32Array.from({ length: frames }, (_, i) => i % 1000)] }
  const readChunk = async (i) => long.channels.map((data) => data.slice(i * 65536, (i + 1) * 65536))
  for (const room of [0, 2, 4]) {
    const env = browser()
    let s = await env.open()
    // A version with a recording of its own, which goes to make room.
    await s.putSample(1, audio(1))
    await s.saveProject(song('old', [{ id: 1 }]))
    await s.keepVersion()
    await s.saveProject(song('now'))
    Object.assign(env, { quota: 1, room })
    assert.equal(await s.putSampleChunks(2, { rate: 48000, sides: 1, frames, chunkFrames: 65536, readChunk }), true)
    assert.equal(env.quota, 0, `the write after ${room} was refused`)
    assert.deepEqual(env.messages, ['Storage is running low. Removed the oldest unnamed project version.'])
    await s.saveProject(song('now', [{ id: 2 }]))
    s = await env.open()
    assert.deepEqual(await s.sample(2), long, `full after ${room}`)
  }
})

test('a song keeps its folder and its mark when it is saved, renamed and copied', async () => {
  const s = await browser().open()
  await s.saveProject(song('one'))
  const id = s.song()
  assert.deepEqual([await s.arrange((list) => putInFolder(list, id, 'Album')), await s.arrange((list) => setState(list, id, 2)), await s.arrange((list) => putInFolder(list, 99, 'Film'))], [true, true, false])
  await s.saveProject(song('one more'))
  await s.copySong(id)
  await s.newSong()
  await s.saveProject(song('two'))
  await s.renameSong(id, 'first')
  assert.deepEqual((await s.songs()).map((x) => [x.name, x.folder, x.state]).sort(), [['first', 'Album', 2], ['one more copy', 'Album', 2], ['two', undefined, undefined]])
  assert.deepEqual(await s.folders(), ['Album'])
})

test('a recording is put together from others of the song, one at a time', async () => {
  const s = await browser().open()
  const frames = (1 << 19) + 9
  await s.putSample(1, { rate: 48000, channels: [new Float32Array(frames).fill(0.25)] })
  await s.putSample(2, { rate: 48000, channels: [new Float32Array(frames).fill(0.5)] })
  const readChunk = async (i, sample) => (await sample(i + 1)).channels
  assert.equal(await s.putSampleChunks(3, { rate: 48000, sides: 1, frames: 2 * frames, chunkFrames: frames, readChunk }), true)
  const { channels: [all] } = await s.sample(3)
  assert.deepEqual([all.length, all[0], all[frames - 1], all[frames], all.at(-1)], [2 * frames, 0.25, 0.25, 0.5, 0.5])
})

test('a refused name says so, and undo steps give way to a new song and to a switch of variants', async () => {
  const env = browser()
  const s = await env.open()
  await s.saveProject(song('one'))
  await s.newSong()
  await s.saveProject(song('two'), undefined, kept('two'))
  env.quota = Infinity
  await assert.rejects(s.renameSong(1, 'new'), { message: 'The song keeps its old name: the browser has no storage space left for this site.' })
  env.quota = 0
  assert.deepEqual((await s.songs()).map((x) => x.name).sort(), ['one', 'two'])
  await s.saveProject(song('two'), undefined, kept('two'))
  await s.versions()
  env.quota = 1
  await s.newSong()
  assert.equal(stepsOf(env, 2), undefined)
  await s.saveProject(song('three'))
  await s.tryVariant('Other')
  await s.saveProject(song('three'), undefined, kept('three'))
  await s.versions()
  env.quota = 1
  const [{ id }] = (await s.variants()).others
  assert.equal(await s.switchVariant(id), true)
})

test('the same sound takes its space once, also in pieces, and each id keeps it without the other', async () => {
  for (const frames of [1, (1 << 19) + 77]) {
    const env = browser()
    let s = await env.open()
    const sound = () => tone(0.1, frames, 2)
    await s.putSample(1, sound())
    assert.equal(await s.isSame(1, sound()), true)
    const before = env.audioCount()
    assert.equal(await s.putSample(2, sound(), 1), true)
    assert.equal(env.audioCount(), before)
    const other = sound()
    other.channels[1][frames - 1] += 0.001
    assert.equal(await s.isSame(1, other), false, 'only its last sample differs')
    for (const not of [{ ...sound(), rate: 44100 }, tone(0.1, frames), tone(0.1, frames + 1, 2), { ...sound(), recorded: 5 }]) assert.equal(await s.isSame(1, not), false)
    assert.equal(await s.isSame(9, sound()), false)
    await s.saveProject(song('both', [{ id: 1 }, { id: 2 }]))
    // Without the first, also for the next page.
    await s.saveProject(song('one', [{ id: 2 }]))
    s = await env.open()
    for (const { id } of await s.versions()) await s.deleteVersion(id)
    assert.deepEqual([await s.sample(1), await s.sample(2)], [undefined, sound()])
    assert.equal(env.audioCount(), before)
    // One that is gone meanwhile is no help.
    await s.putSample(3, sound(), 1)
    assert.deepEqual(await s.sample(3), sound())
    await s.saveProject(song('none'))
    for (const { id } of await s.versions()) await s.deleteVersion(id)
    assert.equal(env.audioCount(), 0)
  }
})

test('doubles that are there already are joined within a song, open or not, and its versions and undo steps stay', async () => {
  const env = browser()
  const s = await env.open()
  const fill = async () => {
    for (const [id, value] of [[1, 0.1], [2, 0.2], [3, 0.1]]) await s.putSample(id, tone(value))
    await s.putSample(4, { ...tone(0.1), recorded: 5 })
    await s.saveProject(song('all', [1, 2, 3, 4].map((id) => ({ id }))), undefined, kept('all'))
    await s.keepVersion('mine')
    await s.steps()
  }
  const check = async () => {
    assert.deepEqual(await Promise.all([1, 2, 3, 4].map((id) => s.sample(id).then(({ channels }) => channels))), [0.1, 0.2, 0.1, 0.1].map((value) => tone(value).channels))
    assert.deepEqual((await s.steps()).json, kept('all'))
    const [version] = await s.versions()
    assert.deepEqual(await s.sample(3, version.id), tone(0.1))
    assert.deepEqual(s.recorded(), [[4, 5]])
  }
  await fill()
  assert.equal((await s.space()).songs[0].alike, 3, 'one was recorded at another time')
  await s.makeRoom(1, 'doubles')
  assert.equal(env.audioCount(), 3)
  await check()
  await s.newSong()
  const second = s.song()
  await fill()
  assert.equal(env.audioCount(), 7)
  await s.openSong(1)
  await s.makeRoom(second, 'doubles')
  assert.equal(env.audioCount(), 6)
  assert.equal((await s.space()).songs.find(({ id }) => id === second).alike, 2)
  await check()
  await s.openSong(second)
  await check()
})

/** A file of four and a bit pieces, and `decode` of `web/audio.js` for it. `each(at)` runs before a piece is handed over. */
function longFile(each = () => {}) {
  const sound = { rate: 48000, channels: [1, -1].map((sign) => Float32Array.from({ length: 4 * PIECE + 7 }, (_, i) => sign * (i % 9973))) }
  const frames = sound.channels[0].length
  async function decode(file, pick, pieces) {
    if (!pieces) return sound
    for (let at = 0; at < frames; at += pieces.frames) {
      await each(at / pieces.frames)
      await pieces.take({ rate: 48000, frames, recorded: -1, at, channels: sound.channels.map((data) => data.slice(at, at + pieces.frames)) })
    }
    return { rate: 48000, recorded: -1 }
  }
  return { sound, frames, decode }
}

test('a long import has two of its pieces in memory at most, and the song has every sample', async () => {
  const env = browser()
  let s = await env.open()
  await s.saveProject(song('before'))
  let now = 0, most = 0
  const held = (by) => { now += by; most = Math.max(most, now) }
  // A save meanwhile must not let go of what is there.
  const { sound, frames, decode } = longFile(async (piece) => { held(1); if (piece === 2) await s.saveProject(song('changed')) })
  const store = { ...s, async takeIn(head) {
    const kept = await s.takeIn(head)
    return { ...kept, add: (...piece) => kept.add(...piece).finally(() => held(-1)) }
  } }
  const sample = await decodeToStore(new Blob(), undefined, { decode, store })
  assert.equal(sample.channels, undefined)
  assert.equal(now, 0)
  assert.equal(most, 2)

  now = most = 0
  const reads = { ...sample, read: (...part) => (held(1), sample.read(...part)) }
  let at = 0
  for await (const { parts } of partsOf(reads)) {
    for (const [side, part] of parts.entries()) assert.deepEqual(part, sound.channels[side].subarray(at, at + part.length))
    at += parts[0].length
    if (at % PIECE === 0 || at === frames) held(-1)
  }
  assert.equal(at, frames)
  assert.equal(most, 2)

  s.hold(1, sample)
  // The app lists it before the import has ended.
  await s.saveProject(song('with it', [{ id: 1 }]))
  await s.putSample(1, sample)
  s.letGo(1)
  await sample.drop()
  await s.saveProject(song('done', [{ id: 1 }]))
  const pieces = [...env.stored().samples.values()].filter(Array.isArray)
  assert.equal(pieces.length, 5)
  for (const side of pieces.flat()) assert.equal(side.buffer.byteLength, side.byteLength)
  s = await env.open()
  assert.deepEqual(await s.sample(1), sound)

  // The same file again takes no more space.
  const again = await decodeToStore(new Blob(), undefined, { decode: longFile().decode, store: s })
  s.hold(2, again)
  assert.equal(await s.isSame(1, again), true)
  assert.equal(await s.putSample(2, again, 1), true)
  await s.saveProject(song('twice', [{ id: 1 }, { id: 2 }]))
  assert.equal(env.audioCount(), 6)
  assert.deepEqual(await s.sample(2), sound)
})

test('a long import that is stopped, refused or not wanted leaves nothing, and one without room is kept in memory', async () => {
  const env = browser()
  const s = await env.open()
  await s.saveProject(song('before'))
  const stop = new AbortController()
  await assert.rejects(decodeToStore(new Blob(), stop.signal, { decode: longFile((piece) => piece === 2 && stop.abort()).decode, store: s }), { name: 'AbortError' })
  assert.equal(env.audioCount(), 0)

  // The file goes away while it is read.
  await assert.rejects(decodeToStore(new Blob(), undefined, { decode: longFile((piece) => { if (piece === 3) throw Error('gone') }).decode, store: s }), /gone/)
  assert.equal(env.audioCount(), 0)

  const refused = await decodeToStore(new Blob(), undefined, { decode: longFile().decode, store: s })
  s.hold(1, refused)
  s.letGo(1)
  await refused.drop()
  assert.equal(env.audioCount(), 0)
  assert.equal(s.has(1), false)

  // The head of the recording takes three writes, and each piece one.
  for (const room of [0, 3, 7]) {
    Object.assign(env, { quota: Infinity, room })
    const { sound, decode } = longFile()
    assert.ok(await decodeToStore(new Blob(), undefined, { decode, store: s }) === sound, `full after ${room}`)
    Object.assign(env, { quota: 0, room: 0 })
    await s.saveProject(song(`room ${room}`))
    assert.equal(env.audioCount(), 0)
  }
  assert.deepEqual(env.messages, [])
})

test('a page that closes at any moment of a long import leaves the song as it was', async () => {
  const bytes = song('before', [{ id: 1 }])
  for (let step = 1, ended = false; !ended; step += 3) {
    const env = browser()
    let s = await env.open()
    await s.putSample(1, audio(1))
    await s.saveProject(bytes)
    env.crash = step
    await decodeToStore(new Blob(), undefined, { decode: longFile().decode, store: s })
    ended = env.crash > 0
    env.crash = Infinity
    s = await env.open()
    assert.deepEqual([await s.project(), await s.sample(1), env.audioCount()], [bytes, audio(1), 1], `closed after ${step}`)
  }
})
