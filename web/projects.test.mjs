import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openProjects } from './projects.js'

const pcm = (value, length = 2) => ({ rate: 48000, channels: [new Float32Array(length).fill(value)] })
function json(name, ...samples) {
  return new TextEncoder().encode(JSON.stringify({
    version: 2,
    project: { name, bpm: 120, tracks: [], clips: [{ start: 6, dur: 2 }] },
    samples: samples.map(([id, frames = 2]) => ({ id, channels: 1, rate: 48000, frames })),
  }))
}

// A request runs in its own task. Each transaction has a private draft, including the
// version-change transaction, and publishes it only after the last task succeeds.
function browser(initial = { version: 0, next: 1, stores: {} }) {
  let state = structuredClone(initial)
  const locks = new Set()
  const env = {
    now: 1000, log: [], failAt: Infinity,
    open: () => openProjects({ database: 'test', now: () => env.now }),
    snapshot: () => structuredClone(state),
    audio: () => state.stores.samples,
    interrupt(at, how) { env.log = []; env.failAt = at; env.how = how },
  }
  function step(label) {
    env.log.push(label)
    if (env.log.length === env.failAt) throw new DOMException(label, env.how)
  }
  function transaction(version) {
    const next = { ...state, version, stores: Object.fromEntries(
      Object.entries(state.stores).map(([name, entries]) => [name, new Map(entries)]),
    ) }
    const queue = []
    function request(label, fn) {
      const req = {}
      queue.push(() => {
        try {
          step(label)
          req.result = fn()
          req.onsuccess?.()
        } catch (error) {
          tx.error = error
          // A stopped tab never receives the request callback.
          if (error.name !== 'AbortError') {
            req.error = error
            req.onerror?.()
          }
        }
      })
      return req
    }
    const tx = {
      create(name) {
        step('create ' + name)
        next.stores[name] = new Map()
      },
      abort() { tx.error ??= new DOMException('Interrupted', 'AbortError') },
      objectStore(name) {
        const data = next.stores[name]
        assert.ok(data)
        return {
          get: (key) => request('get ' + name, () => structuredClone(data.get(key))),
          getAll: () => request('list ' + name, () => structuredClone([...data.values()])),
          getKey: (key) => request('key ' + name, () => data.has(key) ? key : undefined),
          delete: (key) => request('delete ' + name, () => data.delete(key)),
          put: (value, key) => request('put ' + name, () => data.set(key ?? value.id, structuredClone(value))),
          add: (value) => request('add ' + name, () => {
            const id = next.next++
            data.set(id, structuredClone({ ...value, id }))
            return id
          }),
        }
      },
    }
    function run() {
      if (tx.error) return tx.onabort()
      if (queue.length) {
        queue.shift()()
        setImmediate(run)
        return
      }
      try {
        step('commit')
        state = next
        tx.oncomplete()
      } catch (error) {
        tx.error = error
        tx.onabort()
      }
    }
    setImmediate(run)
    return tx
  }
  const indexedDB = {
    open(name, version) {
      const db = {
        transaction: () => transaction(version),
        createObjectStore(name) {
          req.transaction.create(name)
          return req.transaction.objectStore(name)
        },
        close() {},
      }
      const req = { result: db }
      setImmediate(() => {
        try {
          step('open')
          if (state.version === version) return req.onsuccess()
          const tx = req.transaction = transaction(version)
          tx.oncomplete = () => req.onsuccess()
          tx.onabort = () => { req.error = tx.error; req.onerror() }
          req.onupgradeneeded({ oldVersion: state.version })
        } catch (error) {
          req.error = error
          req.onerror()
        }
      })
      return req
    },
  }
  globalThis.indexedDB = indexedDB
  const manager = {
    async request(name, { ifAvailable }, fn) {
      assert.equal(ifAvailable, true)
      if (locks.has(name)) return fn(null)
      locks.add(name)
      try { return await fn({ name }) } finally { locks.delete(name) }
    },
  }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: manager } })
  return env
}

function legacy(version) {
  const project = new Map([['current', json('Existing', [3])]])
  const samples = new Map()
  const stores = { project, samples }
  if (version === 1) samples.set(3, pcm(1))
  else {
    const links = new Map([[3, 'audio:7:3']])
    project.set('history', { links, staged: new Map(), versions: [{ id: 4, links }] })
    stores.versions = new Map([[4, json('Backup', [3])]])
    samples.set('audio:7:3', pcm(1))
  }
  return { version, next: 1, stores }
}

for (const version of [0, 1, 2]) {
  test('upgrade from v' + version + ' can fail or stop at every step without losing the old project', async () => {
    const original = version ? legacy(version) : undefined
    const first = browser(original)
    const db = await first.open()
    const steps = first.log.length
    assert.ok(!first.log.some((name) => name.endsWith(' samples') && name !== 'create samples'))
    const expected = await db.list()
    assert.equal(expected.length, version ? 1 : 0)
    await db.close()
    for (const reason of ['AbortError', 'UnknownError']) {
      for (let i = 1; i <= steps; i++) {
        const env = browser(original)
        const before = env.snapshot()
        env.interrupt(i, reason)
        await assert.rejects(env.open(), reason + ' step ' + i)
        assert.deepEqual(env.snapshot(), before)
        const retry = await env.open()
        assert.deepEqual(await retry.list(), expected)
        if (version) {
          const opened = await retry.open(expected[0].id)
          assert.deepEqual(await opened.project(), json('Existing', [3]))
          assert.deepEqual(await opened.sample(3), pcm(1))
          assert.equal(env.audio().size, 1)
        }
        await retry.close()
      }
    }
  })
}

test('200 songs share one recording, including independent imports with different local ids', async () => {
  const env = browser()
  const db = await env.open()
  const first = await db.create('First')
  const song = await db.open(first)
  await song.save(json('First', [1]), new Map([[1, pcm(1)]]))
  await song.close()
  env.log = []
  for (let i = 1; i < 199; i++) {
    env.now++
    await db.copy(first, 'Copy ' + i)
  }
  assert.ok(!env.log.some((name) => name.endsWith(' samples')))
  env.now++
  const id = await db.create('Last')
  const other = await db.open(id)
  await other.save(json('Last', [7], [8]), new Map([[7, pcm(1)], [8, pcm(1)]]))
  const songs = await db.list()
  assert.equal(songs.length, 200)
  assert.deepEqual(songs[0], { id, name: 'Last', changed: env.now, seconds: 5, bytes: json('Last', [7], [8]).length + 8 })
  assert.equal(env.audio().size, 1)
  await other.save(json('Last', [7]), new Map([[7, pcm(0.5)]]))
  assert.equal(env.audio().size, 2)
  await other.delete()
  assert.equal(env.audio().size, 1)
  for (const entry of songs.slice(1)) await (await db.open(entry.id)).delete()
  assert.equal(env.audio().size, 0)
  assert.deepEqual(await db.list(), [])
  await db.close()
})

test('copies and imports reuse migrated recordings and preserve legacy versions', async () => {
  for (const version of [1, 2]) {
    const env = browser(legacy(version))
    const db = await env.open()
    const song = await db.open(1)
    const copy = await db.open(await db.copy(1))
    const other = await db.open(await db.create('Added'))
    await other.save(json('Added', [19]), new Map([[19, pcm(1)]]))
    assert.equal(env.audio().size, 1)
    await song.save(json('Changed', [3]), new Map([[3, pcm(0.5)]]))
    assert.deepEqual(await copy.sample(3), pcm(1))
    assert.deepEqual(await song.sample(3), pcm(0.5))
    assert.deepEqual(await other.sample(19), pcm(1))
    await copy.delete()
    await other.delete()
    await song.delete()
    assert.equal(env.audio().size, version === 2 ? 1 : 0)
    if (version === 2) {
      assert.deepEqual(env.snapshot().stores.versions.get(4), json('Backup', [3]))
      assert.deepEqual(env.audio().get('audio:7:3'), pcm(1))
    }
    await db.close()
  }
})

test('only a writer may save, rename or delete, and other songs still open for writing', async () => {
  const env = browser()
  const a = await env.open(), b = await env.open()
  const id = await a.create('One')
  const owner = await a.open(id)
  await owner.save(json('One'))
  const reader = await b.open(id)
  assert.equal(reader.writable(), false)
  assert.deepEqual(await reader.project(), json('One'))
  assert.ok((await b.open(await b.create('Two'))).writable())
  await assert.rejects(reader.rename('Overwritten'), /read-only/)
  await assert.rejects(reader.save(json('Overwritten')), /read-only/)
  await assert.rejects(reader.delete(), /read-only/)
  await a.close()
  const writer = await b.open(id)
  assert.equal(writer.writable(), true)
  await writer.rename('Changed')
  assert.ok((await b.list()).some((s) => s.name === 'Changed'))
  await b.close()
})

test('a failed or interrupted request or commit leaves every operation atomic', async (t) => {
  const base = browser(legacy(1))
  const library = await base.open()
  await library.close()
  const original = base.snapshot()
  const operations = {
    list: (db) => db.list(),
    create: (db) => db.create('New'),
    open: (db) => db.open(1),
    project: (_, song) => song.project(),
    sample: (_, song) => song.sample(3),
    save: (_, song) => song.save(json('New', [3]), new Map([[3, pcm(0.5)]])),
    copy: (db) => db.copy(1),
    rename: (_, song) => song.rename('Changed'),
    delete: (_, song) => song.delete(),
  }
  for (const [name, operation] of Object.entries(operations)) {
    let steps = 0
    async function attempt(at, how) {
      const env = browser(original)
      const db = await env.open()
      const song = name === 'open' ? null : await db.open(1)
      env.interrupt(at, how)
      const result = operation(db, song)
      if (!at) {
        await result
        steps = env.log.length
      } else {
        await assert.rejects(result, name + ' at ' + at)
        assert.deepEqual(env.snapshot(), original, name + ' at ' + at)
        if (name === 'open') assert.ok((await db.open(1)).writable())
      }
      await db.close()
    }
    await attempt(0)
    assert.ok(steps > 0)
    for (const how of ['AbortError', 'UnknownError']) {
      for (let i = 1; i <= steps; i++) await attempt(i, how)
    }
    t.diagnostic(name + ' tested at ' + steps + ' boundaries')
  }
})

test('out of room identifies the largest songs without deleting work', async () => {
  const env = browser()
  const db = await env.open()
  for (const name of ['Small', 'Large', 'Medium', 'Huge']) {
    const song = await db.open(await db.create(name))
    const n = { Small: 10, Large: 1000, Medium: 100, Huge: 2000 }[name]
    await song.save(json(name, [1, n]), new Map([[1, pcm(1, n)]]))
  }
  const before = env.snapshot()
  env.interrupt(2, 'QuotaExceededError')
  await assert.rejects(db.create('Full'), (error) => {
    assert.equal(error.name, 'QuotaExceededError')
    assert.match(error.message, /Huge.*Large.*Medium/)
    assert.doesNotMatch(error.message, /Small/)
    return true
  })
  assert.deepEqual(env.snapshot(), before)
  await db.close()
})

test('nothing queued behind deletion can bring back the song', async () => {
  const env = browser()
  const db = await env.open()
  const song = await db.open(await db.create('Goodbye'))
  const deletion = song.delete()
  const lateSave = song.save(json('Stale'))
  await deletion
  await assert.rejects(lateSave, /closed/)
  assert.deepEqual(await db.list(), [])
  await db.close()
})

test('a malformed migration and an incomplete save both preserve the last good state', async () => {
  const broken = legacy(1)
  broken.stores.project.set('current', Uint8Array.of(255))
  const old = browser(broken)
  await assert.rejects(old.open())
  assert.deepEqual(old.snapshot(), broken)
  const env = browser()
  const db = await env.open()
  const writer = await db.open(await db.create('Saved'))
  await writer.save(json('Saved'))
  const saved = env.snapshot()
  await assert.rejects(writer.save(json('Missing', [3])), /Missing/)
  await assert.rejects(writer.save(json('Short', [3]), new Map([[3, pcm(1, 1)]])), /match/)
  assert.deepEqual(env.snapshot(), saved)
  await db.close()
})

test('names survive reopening, including copies, empty projects and subsequent autosaves', async () => {
  const env = browser()
  const db = await env.open()
  const first = await db.create('First')
  const song = await db.open(first)
  await song.save(json('First'))
  const id = await db.copy(first, 'Copy')
  const copy = await db.open(id)
  assert.deepEqual(await copy.project(), json('Copy'))
  await copy.rename('Lumière')
  assert.deepEqual(await copy.project(), json('Lumière'))
  await copy.save(json('Copy'))
  await db.close()
  const reopened = await env.open()
  assert.deepEqual(await (await reopened.open(id)).project(), json('Lumière'))
  assert.deepEqual(await (await reopened.open(first)).project(), json('First'))
  assert.equal((await reopened.list()).find((s) => s.id === id).bytes, json('Lumière').length)
  const empty = await reopened.open(await reopened.create('Untitled'))
  await empty.rename('A new song')
  await empty.save(json('Untitled'))
  assert.deepEqual(await empty.project(), json('A new song'))
  await reopened.close()
})
