import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readBackup, writeBackup } from './backup.js'
import { packProject, unpackProject } from './bundle.js'
import { createOwnTemplates, openTemplateStore, picture } from './own-templates.js'

const encode = (value) => new TextEncoder().encode(JSON.stringify(value))
const parse = (json) => JSON.parse(new TextDecoder().decode(json))
const tone = (value) => ({ rate: 48000, channels: [new Float32Array(400).fill(value)] })
const song = (name, samples = [], clips = []) => encode({ version: 1, project: { name, bpm: 98, tracks: [{ id: 1, colour: 2, group: 0 }, { id: 2, colour: 5, group: 1 }], clips }, samples: samples.map((id) => ({ id })) })
const files = async (store) => Object.fromEntries(await Promise.all((await store.rows()).map(async ({ id, name }) => [name, Buffer.from(await (await store.file(id)).blob.arrayBuffer()).toString('base64')])))

// The IndexedDB operations that own-templates.js uses. `disk.room` is how many more values fit.
function fakeDisk() {
  const disk = { list: new Map(), files: new Map(), room: Infinity }
  const database = {
    transaction(names) {
      const draft = { list: new Map(disk.list), files: new Map(disk.files) }
      const queue = []
      const tx = {
        error: null,
        abort() { tx.error = new DOMException('Aborted', 'AbortError') },
        objectStore: (name) => {
          const request = (work) => {
            const one = {}
            queue.push(() => {
              one.result = work(draft[name])
              if (!tx.error) one.onsuccess?.({ target: one })
            })
            return one
          }
          return {
            get: (key) => request((values) => structuredClone(values.get(String(key)))),
            delete: (key) => request((values) => values.delete(String(key))),
            put: (value, key) => request((values) => {
              if (disk.room-- <= 0) tx.error = new DOMException('Full', 'QuotaExceededError')
              values.set(String(key), structuredClone(value))
            }),
          }
        },
      }
      queueMicrotask(() => {
        for (const run of queue) {
          run()
          if (tx.error) return tx.onabort()
        }
        disk.list = draft.list
        disk.files = draft.files
        tx.oncomplete()
      })
      return tx
    },
  }
  globalThis.indexedDB = {
    open() {
      const opening = { result: database }
      queueMicrotask(() => opening.onsuccess())
      return opening
    },
  }
  return disk
}

/** A page with an open song. `at.ask` does what the app asks for, and `at.shown` is the list it got. */
function page() {
  const at = { shown: [], said: [], opened: [], saved: [], wants: null, open: { id: 1, json: song('Mine', [1]), audio: new Map([[1, tone(0.5)]]) } }
  let jobs = Promise.resolve()
  at.templates = createOwnTemplates({
    request: () => at.wants,
    list: (rows) => (at.shown = rows),
    song: () => at.open.id,
    json: () => at.open.json,
    sample: async (id) => at.open.audio.get(id),
    make(json, name) {
      const all = parse(json)
      all.project.name = name
      return { json: encode(all), ids: all.samples.map(({ id }) => id) }
    },
    check(name, { json, samples }) {
      if (parse(json).version !== 1) throw Error(`${name} was not opened.`)
      return { json, ids: parse(json).samples.map(({ id }) => id), samples }
    },
    open: async (name, checked) => at.opened.push([name, checked]),
    empty: async () => at.opened.push(['', null]),
    leave() {},
    replace: (job) => (jobs = jobs.then(() => job(() => true)).catch((error) => at.said.push(error.message))),
    enqueue: (job) => (jobs = jobs.then(job).catch((error) => at.said.push(error.message))),
    status() {},
    report: (text) => at.said.push(text),
    download: (blob, name) => at.saved.push([blob, name]),
    title: (name) => name,
  })
  at.ask = async (wants) => {
    at.wants = wants
    at.templates.perform()
    await jobs
  }
  at.add = async (file) => {
    at.templates.openFile(file)
    await jobs
  }
  return at
}

test('a template is the song as it was kept, whatever happens to the song or to one made from it', async () => {
  fakeDisk()
  const at = page()
  await at.ask({ act: 'keep', id: 0, name: 'Band', clips: true })
  assert.deepEqual(at.shown.map(({ name, tracks, bpm }) => [name, tracks, bpm]), [['Band', 2, 98]])
  at.open.audio.get(1).channels[0].fill(0)
  at.open.json = song('Changed', [])
  const { id } = at.shown[0]
  for (const _ of [1, 2]) {
    await at.ask({ act: 'start', id })
    const [name, { json, samples }] = at.opened.pop()
    assert.deepEqual([name, parse(json), samples], ['Band', parse(song('Band', [1])), new Map([[1, tone(0.5)]])])
    samples.get(1).channels[0].fill(9)
  }
  assert.deepEqual(at.said, [])
})

test('templates are renamed, replaced, deleted, and one opens for every new song', async () => {
  const disk = fakeDisk()
  const at = page()
  await at.ask({ act: 'keep', id: 0, name: 'A' })
  await at.ask({ act: 'keep', id: 0, name: 'B' })
  const [a, b] = at.shown.map(({ id }) => id)
  assert.equal(await at.templates.forNewSong(), null)
  await at.ask({ act: 'every', id: a, every: true })
  await at.ask({ act: 'every', id: b, every: true })
  assert.deepEqual(at.shown.map(({ every }) => every), [false, true])
  await at.ask({ act: 'rename', id: b, name: 'Best' })
  assert.deepEqual([at.shown[1].name, at.shown[1].every, (await at.templates.forNewSong()).name], ['Best', true, 'Best'])
  at.open.json = song('Mine', [])
  await at.ask({ act: 'keep', id: b, name: 'Best' })
  assert.equal((await at.templates.forNewSong()).checked.samples.size, 0)
  await at.ask({ act: 'delete', id: b })
  await at.ask({ act: 'delete', id: a })
  assert.deepEqual([at.shown, disk.files.size, at.said], [[], 0, []])
  await at.ask({ act: 'start', id: b })
  assert.match(at.said.pop(), /not here any more/)
})

test('a full disk changes nothing, at whichever step it is full', async () => {
  const disk = fakeDisk()
  const at = page()
  await at.ask({ act: 'keep', id: 0, name: 'Band' })
  const before = await files(openTemplateStore())
  at.open.json = song('Other', [])
  for (const room of [0, 1]) {
    for (const wants of [{ act: 'keep', id: at.shown[0].id, name: 'Band' }, { act: 'keep', id: 0, name: 'New' }, { act: 'rename', id: at.shown[0].id, name: 'X' }]) {
      disk.room = room
      await at.ask(wants)
      disk.room = Infinity
      assert.match(at.said.pop(), /^The template was not (kept|renamed): the browser has no storage space left for this site\.$/)
      assert.deepEqual(await files(openTemplateStore()), before)
    }
  }
})

test('a song is not kept in place of another one that was opened meanwhile', async () => {
  fakeDisk()
  const at = page()
  const asked = at.ask({ act: 'keep', id: 0, name: 'Band' })
  at.open.id = 2
  await asked
  assert.deepEqual([at.shown, at.said], [[], ['The template was not kept: another song was opened meanwhile.']])
})

test('a damaged template is not opened, saved or lost, and a new song is empty instead', async () => {
  const disk = fakeDisk()
  const at = page()
  await at.ask({ act: 'keep', id: 0, name: 'Band' })
  await at.ask({ act: 'keep', id: 0, name: 'Good' })
  const { id } = at.shown[0]
  await at.ask({ act: 'every', id, every: true })
  const piece = disk.files.get(`${id},0`)
  for (const harm of [() => (piece[piece.length >> 1] ^= 1), () => disk.files.delete(`${id},0`)]) {
    harm()
    for (const act of ['start', 'save', 'rename']) {
      await at.ask({ act, id, name: 'Y' })
      assert.match(at.said.pop(), /“Band”.*damaged/)
    }
    assert.equal(await at.templates.forNewSong(), null)
    assert.match(at.said.pop(), /damaged.*This song is empty instead\.$/)
    assert.deepEqual([at.opened, at.saved, at.shown.map(({ name }) => name)], [[], [], ['Band', 'Good']])
  }
  const made = []
  const { failed } = await writeBackup({
    songs: [], sounds: null, settings: {}, templates: await at.templates.rows(), template: at.templates.file,
    open: async () => ({ most: Infinity, put: async (data) => void made.push(new Blob([data])), close() {}, abort() {} }),
  })
  assert.match(failed.join(), /^the template Band \(.*damaged/)
})

test('templates go out and in as files and with a backup, and none comes twice', async () => {
  fakeDisk()
  const at = page()
  await at.ask({ act: 'keep', id: 0, name: 'Band' })
  await at.ask({ act: 'save', id: at.shown[0].id })
  const [blob, name] = at.saved[0]
  assert.equal(name, 'Band.bloodtemplate')
  const parts = []
  const open = async () => ({ most: Infinity, put: async (data, position) => void parts.push([position, new Blob([data])]), close() {}, abort() {} })
  await writeBackup({ songs: [], sounds: null, settings: {}, templates: await at.templates.rows(), template: at.templates.file, open })
  const backup = new Blob(parts.sort(([a], [b]) => a - b).map(([, data]) => data))
  const found = await readBackup(backup)
  assert.deepEqual([found.complete, found.templates.map((one) => one.name)], [true, ['Band']])
  assert.equal((await readBackup(backup.slice(0, backup.size - 2048))).complete, false)

  await at.add(new File([blob], name))
  assert.deepEqual(await at.templates.bringAll(found.templates), [])
  assert.equal(at.shown.length, 1)
  // Another one of that name stands beside it.
  await at.add(new File([await packProject(song('Band'), new Map())], 'x.bloodtemplate'))
  assert.deepEqual(at.shown.map((row) => row.name), ['Band', 'Band 2'])
  fakeDisk()
  const other = page()
  assert.deepEqual(await other.templates.bringAll([...found.templates, { name: 'Broken', file: blob.slice(0, 90) }]), ['The template “Broken” was not brought back: This file is not a Bloodline project.'])
  assert.deepEqual((await unpackProject(await other.templates.file(other.shown[0].id))).samples, new Map([[1, tone(0.5)]]))
  await other.add(new File(['nothing'], 'bad.bloodtemplate'))
  assert.match(other.said.pop(), /^bad\.bloodtemplate was not added to your templates: /)
  assert.equal(other.shown.length, 1)
})

test('the picture has the tracks in their colours with their clips, and no more than the app takes', () => {
  const clips = [{ track: 1, start: 0, dur: 4, tempo: 60 }, { track: 1, start: 4, dur: 4, tempo: 60 }, { track: 2, start: 8, dur: 8, tempo: 60 }]
  assert.deepEqual(picture(song('x', [], clips)), {
    tracks: 2, bpm: 98, clips: true,
    lines: [{ colour: 2, inside: false, spans: [0, 0.5] }, { colour: 5, inside: true, spans: [0.5, 1] }],
  })
  const many = Array.from({ length: 40 }, (_, i) => ({ track: 1, start: 4 * i, dur: 1, tempo: 60 }))
  const { spans } = picture(song('x', [], many)).lines[0]
  assert.ok(spans.length <= 24 && spans.every((at) => at >= 0 && at <= 1))
})
