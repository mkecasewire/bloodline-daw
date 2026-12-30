import assert from 'node:assert/strict'
import { test } from 'node:test'
import { packProject, unpackProject } from './bundle.js'
import { openStore, whyRefused } from './store.js'

// IndexedDB compares keys that are arrays by what is in them; a Map does not.
const asKey = (key) => (Array.isArray(key) ? JSON.stringify(key) : key)
const fromKey = (key) => (String(key).startsWith('[') ? JSON.parse(key) : key)

// Only the IndexedDB operations used by store.js. Run requests in order, including
// any added by onsuccess. A tab closing before commit loses the entire transaction.
function browser(stores = {}) {
  const env = {
    now: 1700000000000, messages: [], owner: true, quota: 0, crash: Infinity,
    open: (wanted) => openStore((message) => env.messages.push(message), () => env.now, wanted),
    audioCount: () => stores.samples.size,
    stored: () => stores,
    backup: () => stores.project.get('before-songs'),
  }
  // A database without this has the version before there were several songs.
  let updated = false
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
      const tx = {
        abort() { tx.error = new DOMException('Aborted', 'AbortError') },
        objectStore(name) {
          assert.ok(names.includes(name))
          return {
            get: (key) => request(() => structuredClone(draft[name].get(asKey(key)))),
            getAllKeys: () => request(() => [...draft[name].keys()].map(fromKey)),
            delete: (key) => request(() => draft[name].delete(asKey(key))),
            put: (value, key) => request(() => {
              if (env.quota > 0) {
                env.quota--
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
  assert.equal(await s.restoreVersion(backup.id), true)
  assert.deepEqual(await s.sample(1), audio(2))
  assert.equal(await s.deleteVersion(first.id), true)
  assert.equal(await s.readVersion(first.id), undefined)
  assert.equal(await s.restoreVersion(first.id), false)
  assert.equal(env.audioCount(), 1)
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
      needs.set(copy.id, new Set(files(await s.readSong(copy.id)).map(({ name }) => name)))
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
  for (const at of [9, 12, 1000]) await s.rescue.piece(at, piece(at))
  await s.putSample(5, audio(5))
  await s.saveProject(song('two'))
  s = await env.open()
  const { from, end, channels, rate, played } = await s.rescue.read()
  const sound = await s.rescue.sound(0)
  assert.deepEqual([from, end, rate, played, channels, sound.length], [9, 1003, 48000, 7, 1, 994])
  assert.deepEqual([...sound.subarray(0, 7), sound[993]], [9, 10, 11, 12, 13, 14, 0, 1002])
  // The next recording takes its place, and one without sound is nothing.
  await s.rescue.begin({ rate: 48000, played: 7 })
  assert.equal(await s.rescue.read(), undefined)
  await s.rescue.piece(1, piece(1))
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
  await s.copySong(1)

  s = await env.open()
  same(await s.project(), two.whole)
  assert.equal(await s.restoreVersion(first), true)
  same(await s.project(), one.whole)
  for (const { id } of await s.versions()) if (id !== first) same(await s.readVersion(id), two.whole)

  // The copy keeps what the first song lets go of.
  await s.openSong(2)
  assert.equal(await s.deleteSong(1), true)
  assert.equal(settingsIn(env), 2)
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
