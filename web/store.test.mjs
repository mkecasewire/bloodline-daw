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
    open: () => openStore((message) => env.messages.push(message), () => env.now),
    audioCount: () => stores.samples.size,
  }
  const db = {
    createObjectStore(name) { stores[name] = new Map() },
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
        if (!stores.versions) req.onupgradeneeded({ oldVersion: stores.project ? 1 : 0, target: req })
        req.onsuccess()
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

test('reusing an id after clearing and reloading cannot overwrite old audio, even for identical JSON', async () => {
  const env = browser()
  let s = await env.open()
  const bytes = song('same', [{ id: 1 }])
  await s.putSample(1, audio(1))
  await s.saveProject(bytes)
  await s.clear()
  s = await env.open()
  assert.equal(await s.project(), undefined)
  const [first] = await s.versions()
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
  for (let step = 1; step <= 80; step++) {
    env.now += 1000
    const versions = await s.versions()
    const id = versions[pick(versions.length)]?.id
    const samples = files(current)
    const action = pick(6)
    if (action === 0 && id != null) {
      current = await s.readVersion(id)
      assert.equal(await s.restoreVersion(id), true)
    } else if (action === 1 && id != null) {
      assert.equal(await s.deleteVersion(id), true)
    } else if (action === 2) {
      await s.keepVersion('take ' + step)
    } else {
      if (action === 3) {
        await s.clear()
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
    assert.equal(env.audioCount(), live.size, `step ${step}`)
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
    if (env.crash > 0) await s.clear()
    if (env.crash > 0) await s.putSample(1, audio(3))
    if (env.crash > 0) await s.saveProject(c)
    const crashed = env.crash <= 0
    env.crash = Infinity
    const reopened = await env.open()
    if (!crashed) {
      assert.deepEqual(await reopened.project(), c)
      assert.deepEqual(await reopened.sample(1), audio(3))
    }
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
  await other.clear()
  assert.deepEqual(await s.project(), song('current'))
  assert.deepEqual(await s.readVersion(id), song('saved'))
  assert.equal((await s.versions()).length, 1)
})

test('an unreadable legacy save keeps its audio until the user starts over', async () => {
  for (const text of ['{', '{"project":{"bpm":100,"clips":[],"tracks":[]}}']) {
    const bytes = new TextEncoder().encode(text)
    const env = browser({ project: new Map([['current', bytes]]), samples: new Map([[1, audio(1)]]) })
    const s = await env.open()
    assert.deepEqual(await s.project(), bytes)
    assert.equal(env.audioCount(), 1)
    s.protect()
    assert.equal(await s.saveProject(song('unwanted')), false)
    await s.clear()
    assert.equal(await s.saveProject(song('new')), true)
    assert.equal(env.audioCount(), 0)
  }
})

test('a failed clear cannot let the next autosave overwrite a project without a backup', async () => {
  const env = browser()
  const s = await env.open()
  await s.saveProject(song('current'))
  env.quota = Infinity
  await s.clear()
  env.quota = 0
  assert.equal(await s.saveProject(song('new')), false)
  assert.deepEqual(await s.project(), song('current'))
  await s.clear()
  assert.equal(await s.saveProject(song('new')), true)
  const [v] = await s.versions()
  assert.deepEqual(await s.readVersion(v.id), song('current'))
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

test('a project file replaces the project and audio with the same ids, whole or not at all', async () => {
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
      const old = (await s.versions()).at(-1)
      assert.deepEqual(await s.sample(1, old.id), audio(1))
    } else assert.equal(env.audioCount(), 2)
    outcomes += opened ? 'new' : 'old '
  }
  assert.ok(outcomes.startsWith('old old '))
})

test('what is changed while a project file is being stored is kept with the earlier versions', async () => {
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
  const names = new Map()
  for (const { id } of await s.versions()) names.set(JSON.parse(new TextDecoder().decode(await s.readVersion(id))).project.name, id)
  assert.ok(names.has('mine'))
  assert.ok(names.has('mine, changed'))
  assert.deepEqual(await s.sample(1, names.get('mine, changed')), audio(1))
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
  await s.clear()
  assert.equal(await s.openProject(json, samples), true)
  s = await env.open()
  assert.ok(same(await s.sample(1)))
  assert.equal(env.audioCount(), 8)
  // The first copy goes with the last version that used it, in all its pieces.
  for (const { id } of await s.versions()) await s.deleteVersion(id)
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
  const cleared = s.clear()
  s.leave(song('empty'))
  await cleared
  s = await env.open()
  assert.equal(await s.project(), undefined)
  assert.deepEqual(await s.readVersion((await s.versions())[0].id), song('later'))

  // A second tab saves nothing.
  env.owner = false
  s = await env.open()
  s.leave(song('second tab'))
  assert.equal(kept.size, 0)
  assert.deepEqual(env.messages, ['Bloodline is already open in another tab. Changes made in this one are not saved.'])

  // No room for the copy, or no storage at all.
  env.owner = true
  globalThis.localStorage = { getItem() { throw Error('no') }, setItem() { throw Error('full') }, removeItem() { throw Error('no') } }
  s = await env.open()
  s.leave(song('too large'))
  assert.equal(await s.saveProject(song('still works')), true)
  delete globalThis.localStorage
})
