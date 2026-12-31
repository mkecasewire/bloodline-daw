// Copies in a made-up folder: node --test web/folder-copies.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { unpackProject } from './bundle.js'
import { canCopy, COPIES, copyTitle, createCopyReminder, createFolderCopies } from './folder-copies.js'

const MINUTE = 60_000
const fault = (name) => Object.assign(Error(name), { name })

/** A folder in memory that treats files as Chrome does: renaming replaces what has the name without asking. */
function madeFolder(clock, name = 'Copies') {
  const files = new Map()
  const inside = new Map()
  const folder = {
    name, files, permission: 'granted', asks: 0, room: Infinity, onWrite: () => {}, onClose: () => {},
    names: () => [...files.keys()].sort(),
    add: (name, text) => files.set(name, { data: new Blob([text]), modified: clock.time }),
    isSameEntry: async (other) => other === folder,
    queryPermission: async () => folder.permission,
    requestPermission: async () => (folder.asks++, (folder.permission = folder.answer ?? 'granted')),
    check() {
      if (folder.permission !== 'granted') throw fault('NotAllowedError')
      if (folder.missing) throw fault('NotFoundError')
    },
    async getFileHandle(name, { create } = {}) {
      folder.check()
      if (!files.has(name)) {
        if (!create) throw fault('NotFoundError')
        folder.add(name, '')
      }
      return handle(name)
    },
    inside,
    async getDirectoryHandle(name, { create } = {}) {
      folder.check()
      if (files.has(name)) throw fault('TypeMismatchError')
      if (!inside.has(name)) {
        if (!create) throw fault('NotFoundError')
        inside.set(name, madeFolder(clock, name))
      }
      return inside.get(name)
    },
    async removeEntry(name) {
      folder.check()
      if (!files.delete(name)) throw fault('NotFoundError')
    },
  }
  const handle = (name) => ({
    async getFile() {
      folder.check()
      if (!files.has(name)) throw fault('NotFoundError')
      const { data, modified } = files.get(name)
      return Object.assign(data.slice(), { lastModified: modified })
    },
    async createWritable() {
      const parts = []
      let size = 0
      return {
        async write({ position, data }) {
          await folder.onWrite()
          folder.check()
          const part = new Blob([data])
          if ((size += part.size) > folder.room) throw fault('QuotaExceededError')
          parts.push({ position, part })
        },
        async close() {
          await folder.onClose()
          parts.sort((a, b) => a.position - b.position)
          files.set(name, { data: new Blob(parts.map(({ part }) => part)), modified: clock.time })
        },
        async abort() {},
      }
    },
    async move(to) {
      folder.check()
      if (folder.crash) await new Promise(() => {})
      files.set(to, files.get(name))
      files.delete(name)
      name = to
    },
  })
  return folder
}

function memory() {
  const kept = new Map()
  return { kept, get: async (key) => kept.get(key), set: async (key, value) => void kept.set(key, value) }
}

/** Locks as a browser has them, for all tabs that share this. */
function madeLocks() {
  let last = Promise.resolve()
  return { request: (_, job) => (last = last.then(job, job)) }
}

const madeSong = (name = 'Night', id = 1) => ({
  id, name, changed: 1, edits: 0,
  audio: new Map([[3, { rate: 48000, channels: [Float32Array.of(0.1, -0.2, 0.3), Float32Array.of(0, 1, -1)] }], [4, { rate: 44100, channels: [Float32Array.of(0.5)] }]]),
})

function page({ clock = { time: Date.UTC(2026, 11, 31, 12) }, folder = madeFolder(clock), storage = memory(), locks = madeLocks(), song = madeSong() } = {}) {
  const timers = new Set()
  const it = { clock, folder, storage, locks, song, recording: false, told: [], warnings: [], asked: [], ready: true }
  it.copies = createFolderCopies({
    storage, locks, now: () => clock.time,
    later: (job, ms) => {
      const timer = { job, at: clock.time + ms }
      timers.add(timer)
      return timer
    },
    cancel: (timer) => timers.delete(timer),
    pick: async () => it.folder,
    tell: (state, text) => it.told.push([state, text]),
    warn: (text) => it.warnings.push(text),
    ask: (name) => it.asked.push(name),
    host: {
      song: () => it.song.id,
      ready: () => it.ready,
      recording: () => it.recording,
      take: () => ({ json: bytes(it.song), readers: new Map([...it.song.audio].map(([id, sample]) => [id, async () => (id === it.lost ? undefined : sample)])) }),
      rows: async () => [it.song],
    },
  })
  it.edit = () => {
    it.song.edits++
    it.song.changed = clock.time
    it.copies.changed()
  }
  it.settle = async () => { for (let i = 0; i < 40; i++) await new Promise((resolve) => setImmediate(resolve)) }
  it.pass = async (ms) => {
    const end = clock.time + ms
    for (;;) {
      const next = [...timers].filter(({ at }) => at <= end).sort((a, b) => a.at - b.at)[0]
      if (!next) break
      timers.delete(next)
      clock.time = Math.max(clock.time, next.at)
      next.job()
      await it.settle()
    }
    clock.time = end
  }
  it.state = () => it.told.at(-1)
  return it
}

const bytes = ({ name, edits, audio }) => new TextEncoder().encode(JSON.stringify({
  version: 1, project: { name, edits }, samples: [...audio].map(([id, { rate, channels }]) => ({ id, rate, channels: channels.length, frames: channels[0].length })),
}))
const edits = async (folder, name) => JSON.parse(new TextDecoder().decode((await unpackProject(folder.files.get(name).data)).json)).project.edits

test('a minute after the last change the same song is in the folder, with all its audio, and three copies stay', async () => {
  const it = page()
  await it.copies.choose()
  it.folder.add('Mine.bloodline', 'of the person')
  const before = it.folder.names().length
  it.edit()
  await it.pass(50_000)
  it.edit()
  await it.pass(50_000)
  assert.equal(it.folder.names().length, before)
  await it.pass(10_000)
  const [name] = it.folder.names().filter((x) => x.startsWith('Night 2026')).slice(-1)
  const { json, samples } = await unpackProject(it.folder.files.get(name).data)
  assert.deepEqual([json, samples], [bytes(it.song), it.song.audio])
  for (let i = 0; i < 4; i++) {
    it.edit()
    await it.pass(2 * MINUTE)
  }
  const [mine, ...names] = it.folder.names()
  assert.equal(mine, 'Mine.bloodline')
  assert.deepEqual(await Promise.all(names.map((x) => edits(it.folder, x))), [4, 5, 6])
  assert.equal(it.state()[0], COPIES.on)
})

test('the copy of a song lies in the folder that the song has in the list, and moves on with it', async () => {
  const it = page()
  const names = () => [it.folder.names(), ...[...it.folder.inside].map(([name, { names }]) => [name, names().length])]
  await it.copies.choose()
  const make = async (folder, times) => {
    it.song.folder = folder
    for (let i = 0; i < times; i++) {
      it.edit()
      await it.pass(2 * MINUTE)
    }
  }
  await make('Album: 1', 2)
  assert.deepEqual([it.folder.names().length, names()[1]], [1, ['Album_ 1', 2]])
  // Three copies in all: the oldest go from where they are.
  await make('Film', 2)
  assert.deepEqual(names(), [[], ['Album_ 1', 1], ['Film', 2]])
  // A folder that somebody deleted, and a file that has the name of the next one.
  it.folder.inside.delete('Album_ 1')
  it.folder.add('Notes', 'of the person')
  await make('Notes', 1)
  assert.equal(it.folder.names().length, 2)
  assert.deepEqual(names().slice(1), [['Film', 2]])
  assert.equal(it.state()[0], COPIES.on)
})

test('only files that are still as they were written here are deleted', async () => {
  const it = page()
  await it.copies.choose()
  const [first] = it.folder.names()
  it.folder.add(first, 'the person saved something else under this name')
  for (let i = 0; i < 5; i++) {
    it.edit()
    await it.pass(2 * MINUTE)
  }
  assert.equal(it.folder.names().length, 4)
  assert.ok(it.folder.files.has(first))
  // A name that is taken is not written over.
  const taken = `Night ${/\d.*(?=\.bloodline)/.exec(it.folder.names().at(-1))[0]}.bloodline`
  it.edit()
  const time = it.clock.time + MINUTE
  const d = new Date(time)
  const next = taken.replace(/\d\d\.\d\d\.\d\d/, [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join('.'))
  it.folder.add(next, 'someone else')
  await it.pass(MINUTE)
  assert.equal(await it.folder.files.get(next).data.text(), 'someone else')
  assert.ok(it.folder.files.has(next.replace('.bloodline', ' (2).bloodline')))
})

test('a file with other bytes of the same size and about the same time stays, and a rounded time does not keep a copy for ever', async () => {
  const it = page()
  await it.copies.choose()
  const [first] = it.folder.names()
  const { data, modified } = it.folder.files.get(first)
  const other = new Uint8Array(await data.arrayBuffer())
  other[60] ^= 1
  it.folder.files.set(first, { data: new Blob([other]), modified })
  it.edit()
  await it.pass(2 * MINUTE)
  const second = it.folder.names().find((x) => x !== first)
  // A disk that keeps the time in steps of two seconds.
  it.folder.files.get(second).modified += 1500
  for (let i = 0; i < 4; i++) {
    it.edit()
    await it.pass(2 * MINUTE)
  }
  assert.deepEqual(new Uint8Array(await it.folder.files.get(first).data.arrayBuffer()), other)
  assert.ok(!it.folder.files.has(second))
  assert.equal(it.folder.names().length, 4)
})

test('a copy that is given up in its last step is not published, takes nothing away and says nothing', async () => {
  const make = async () => {
    const it = page()
    await it.copies.choose()
    for (let i = 0; i < 2; i++) {
      it.edit()
      await it.pass(2 * MINUTE)
    }
    return { it, folder: it.folder, before: it.folder.names() }
  }
  const attempt = async ({ it, folder }, act) => {
    let calls = 0
    folder.onClose = () => { if (!calls++) act() }
    it.edit()
    await it.pass(MINUTE)
    assert.equal(calls > 0, true)
  }
  const recorded = await make()
  await attempt(recorded, () => (recorded.it.recording = true))
  assert.deepEqual(recorded.folder.names(), recorded.before)
  recorded.it.recording = false
  await recorded.it.pass(MINUTE)
  assert.equal(await edits(recorded.folder, recorded.folder.names().at(-1)), recorded.it.song.edits)
  assert.equal(recorded.folder.names().length, 3)

  const stopped = await make()
  await attempt(stopped, () => void stopped.it.copies.stop())
  await stopped.it.pass(20 * MINUTE)
  assert.deepEqual(stopped.folder.names(), stopped.before)
  assert.deepEqual(stopped.it.state(), [COPIES.off, ''])

  const moved = await make()
  await attempt(moved, () => {
    moved.it.folder = madeFolder(moved.it.clock, 'Elsewhere')
    void moved.it.copies.choose()
  })
  assert.deepEqual(moved.folder.names(), moved.before)
  assert.match(moved.it.state()[1], /“Elsewhere”/)
  assert.equal(await edits(moved.it.folder, moved.it.folder.names()[0]), moved.it.song.edits)
})

test('a full disk and a lost permission are named, leave nothing behind and take no copy away', async () => {
  const it = page()
  await it.copies.choose()
  const good = it.folder.names()
  it.folder.room = 100
  it.edit()
  await it.pass(MINUTE)
  assert.deepEqual(it.folder.names(), good)
  assert.match(it.warnings.at(-1), /“Night” was not copied: the disk with the folder “Copies” is full.*still in this browser/)
  assert.equal(it.state()[0], COPIES.failed)
  // With room again it is made up for by itself.
  it.folder.room = Infinity
  await it.pass(10 * MINUTE)
  assert.equal(it.folder.names().length, 2)
  assert.equal(it.warnings.at(-1), '')

  it.folder.permission = 'prompt'
  for (let i = 0; i < 2; i++) {
    it.edit()
    await it.pass(2 * MINUTE)
  }
  assert.equal(it.folder.names().length, 2)
  assert.deepEqual([it.asked.filter(Boolean), it.folder.asks, it.state()[0]], [['Copies'], 0, COPIES.ask])
  await it.copies.again()
  assert.equal(await edits(it.folder, it.folder.names().at(-1)), it.song.edits)

  it.folder.missing = true
  it.edit()
  await it.pass(MINUTE)
  assert.match(it.warnings.at(-1), /the folder “Copies” was not found/)
})

test('nothing is written while recording, also when a recording begins in the middle', async () => {
  const it = page()
  await it.copies.choose()
  const before = it.folder.names()
  it.recording = true
  it.edit()
  await it.pass(5 * MINUTE)
  assert.deepEqual(it.folder.names(), before)
  it.recording = false
  it.folder.onWrite = () => (it.recording = true)
  await it.pass(MINUTE)
  assert.deepEqual(it.folder.names(), before)
  it.folder.onWrite = () => {}
  it.recording = false
  await it.pass(MINUTE)
  assert.equal(it.folder.names().length, 2)
})

test('after a crash the unfinished file goes, and the next start copies what was missed', async () => {
  const first = page()
  await first.copies.choose()
  first.folder.crash = true
  first.edit()
  await first.pass(MINUTE)
  assert.equal(first.folder.names().filter((x) => x.endsWith('.part')).length, 1)
  first.folder.crash = false
  first.folder.add(`${first.folder.names().find((x) => x.endsWith('.part'))}.crswap`, 'half')
  // The lock of a page that is gone is free.
  const next = page({ ...first, locks: madeLocks() })
  await next.copies.start()
  await next.pass(MINUTE)
  assert.ok(next.folder.names().every((x) => x.endsWith('.bloodline')))
  assert.equal(next.folder.names().length, 2)
  await next.pass(20 * MINUTE)
  assert.equal(next.folder.names().length, 2)
})

test('two tabs with songs of one name keep three copies of each', async () => {
  const one = page()
  await one.copies.choose()
  const two = page({ ...one, song: madeSong('Night', 2) })
  await two.copies.start()
  for (let i = 0; i < 5; i++) {
    one.edit()
    two.edit()
    await Promise.all([one.pass(2 * MINUTE), two.pass(0)])
    await two.pass(2 * MINUTE)
  }
  await two.settle()
  const list = one.storage.kept.get('copies')
  assert.deepEqual([1, 2].map((id) => list.filter(({ song }) => song === id).length), [3, 3])
  assert.deepEqual(list.map(({ name }) => name).sort(), one.folder.names())
})

test('a song that is left at once is copied too, and lost audio never pushes complete copies out', async () => {
  const it = page()
  await it.copies.choose()
  it.edit()
  it.ready = false
  it.copies.leave()
  it.song = madeSong('Day', 2)
  it.ready = true
  it.copies.opened()
  await it.settle()
  assert.deepEqual((await Promise.all(it.folder.names().map((x) => edits(it.folder, x)))).sort(), [0, 1])
  await it.pass(MINUTE)
  assert.equal(it.folder.names().filter((x) => x.startsWith('Day')).length, 1)
  for (let i = 0; i < 2; i++) {
    it.edit()
    await it.pass(2 * MINUTE)
  }
  const whole = it.folder.names().filter((x) => x.startsWith('Day'))
  it.lost = 4
  for (let i = 0; i < 4; i++) {
    it.edit()
    await it.pass(2 * MINUTE)
  }
  const names = it.folder.names().filter((x) => x.startsWith('Day'))
  assert.ok(whole.every((x) => names.includes(x)))
  assert.equal(names.length, 6)
  assert.match(it.warnings.at(-1), /without 1 audio file that this browser has lost/)
})

test('a song that was emptied pushes nothing out', async () => {
  const it = page()
  await it.copies.choose()
  const before = it.folder.names()
  it.song.audio = new Map()
  for (let i = 0; i < 4; i++) {
    it.edit()
    await it.pass(2 * MINUTE)
  }
  assert.deepEqual(it.folder.names(), before)
})

test('a large song is written every ten minutes at most', async () => {
  const it = page()
  await it.copies.choose()
  it.storage.kept.get('copies')[0].size = 300e6
  it.edit()
  await it.pass(8 * MINUTE)
  assert.equal(it.folder.names().length, 1)
  await it.pass(2 * MINUTE)
  assert.equal(it.folder.names().length, 2)
})

test('names of songs become names that systems take, and a browser without folders is told apart', () => {
  assert.equal(copyTitle(' ../a:b '), '_._a_b')
  assert.equal(copyTitle(''), 'Song')
  assert.ok(new TextEncoder().encode(copyTitle('🎹'.repeat(200))).length <= 160)
  assert.equal(canCopy({ navigator: {} }), false)
})

test('an hour of work without a saved copy reminds once, also over a reload, and pauses do not count', () => {
  const kept = new Map()
  const storage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) }
  let time = 0
  let reminded = 0
  const make = () => createCopyReminder({ remind: () => reminded++, storage, now: () => time })
  let work = make()
  const minutes = (n) => { for (let i = 0; i < n; i++) { time += MINUTE; work.changed(1) } }
  minutes(31)
  time += 5 * 60 * MINUTE
  work = make()
  minutes(30)
  assert.equal(reminded, 0)
  minutes(2)
  assert.equal(reminded, 1)
  minutes(50)
  work.saved(1)
  minutes(50)
  assert.equal(reminded, 1)
})
