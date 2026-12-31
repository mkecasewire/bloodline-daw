import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { decodeAll, gather, kindOf } from './gather.js'

const file = (name, content = 'x') => new File([content], name)
const paths = ({ files }) => files.map(({ path }) => path)

// Made-up versions of what a browser gives for a drop.
const fileEntry = (name, content) => ({ isFile: true, name, file: (resolve) => resolve(file(name, content)) })
const lockedEntry = (name) => ({ isFile: true, name, file: (_, reject) => reject(new DOMException('', 'NotReadableError')) })
const folderEntry = (name, entries) => ({
  isDirectory: true,
  name,
  createReader() {
    let at = 0
    return { readEntries: (resolve) => resolve(entries.slice(at, (at += 100))) }
  },
})
const drop = (...entries) => ({ items: entries.map((entry) => ({ kind: 'file', webkitGetAsEntry: () => entry })) })

test('nested folders become one list in natural order, without hidden and system files', async () => {
  const found = await gather(drop(
    fileEntry('loose.wav'),
    folderEntry('Drums', [
      fileEntry('Kick 10.wav'),
      fileEntry('kick 2.wav'),
      fileEntry('.DS_Store'),
      fileEntry('Thumbs.db'),
      folderEntry('__MACOSX', [fileEntry('Kick 1.wav')]),
      folderEntry('Hats', [folderEntry('Open', [fileEntry('a.wav')]), fileEntry('b.wav')]),
    ]),
  ))
  assert.deepEqual(paths(found), [
    'Drums/Hats/b.wav', 'Drums/Hats/Open/a.wav', 'Drums/kick 2.wav', 'Drums/Kick 10.wav', 'loose.wav',
  ])
  assert.deepEqual(found.problems, [])
  assert.equal(found.notice, '')
})

test('the files of a folder input and the handles of a folder picker give the same list', async () => {
  const inside = (path) => Object.defineProperty(file(path.split('/').pop()), 'webkitRelativePath', { value: path })
  const chosen = ['S/b 10.wav', 'S/.git/x', 'S/b 2.wav', 'S/a/z.wav'].map(inside)
  const handle = (name) => ({ kind: 'file', name, getFile: async () => file(name) })
  const folder = (name, items) => ({ kind: 'directory', name, async *values() { yield* items } })
  const picked = folder('S', [
    handle('b 10.wav'), folder('.git', [handle('x')]), handle('b 2.wav'), folder('a', [handle('z.wav')]),
  ])
  const expected = ['S/a/z.wav', 'S/b 2.wav', 'S/b 10.wav']
  assert.deepEqual(paths(await gather(chosen)), expected)
  assert.deepEqual(paths(await gather([picked])), expected)
})

test('a folder of more than 100 files arrives whole, up to a limit that is stated', async () => {
  const many = Array.from({ length: 250 }, (_, i) => fileEntry(`${250 - i}.wav`))
  const all = await gather(drop(folderEntry('Many', many)), { limit: 250 })
  assert.equal(all.files.length, 250)
  assert.equal(all.files[249].path, 'Many/250.wav')
  assert.equal(all.notice, '')

  const some = await gather(drop(folderEntry('Many', many)), { limit: 120 })
  assert.equal(some.files.length, 120)
  assert.equal(some.files[119].path, 'Many/120.wav')
  assert.match(some.notice, /first 120 files/)
})

test('a file or folder that cannot be opened is named and the rest is listed', async () => {
  const locked = { ...folderEntry('Locked'), createReader: () => ({ readEntries: (_, reject) => reject(Error()) }) }
  const found = await gather(drop(fileEntry('a.wav'), lockedEntry('b.wav'), locked, fileEntry('z.wav')))
  assert.deepEqual(paths(found), ['a.wav', 'z.wav'])
  assert.deepEqual(found.problems.map(({ message }) => message), [
    'b.wav was not imported: the file cannot be opened.',
    'Locked was not imported: the folder cannot be opened.',
  ])
})

test('listing can be stopped', async () => {
  const stop = new AbortController()
  const last = { isFile: true, name: '2.wav', file: (resolve) => { stop.abort(); resolve(file('2.wav')) } }
  const found = await gather(drop(fileEntry('1.wav'), last, fileEntry('3.wav')), { signal: stop.signal })
  assert.deepEqual(paths(found), ['1.wav', '2.wav'])
  assert.equal(found.stopped, true)
})

test('the first bytes decide the kind, and the name only where they do not tell', async () => {
  const bytes = (...values) => Uint8Array.from(values)
  const cases = [
    ['audio', 'a.txt', 'RIFF0000WAVEfmt '],
    ['audio', 'a', 'FORM0000AIFFCOMM'],
    ['audio', 'a.mp4', 'fLaC'],
    ['audio', 'a.bin', bytes(0xff, 0xfb, 0x90, 0x64)],
    ['audio', 'a.mp4', '\0\0\0\x20ftypM4A '],
    ['audio', 'a.webm', new Blob([bytes(0x1a, 0x45, 0xdf, 0xa3), 'webm A_OPUS'])],
    ['audio', 'padded.mp3', bytes(0, 0, 0, 0)],
    ['video', 'a.webm', new Blob([bytes(0x1a, 0x45, 0xdf, 0xa3), 'webm V_VP9 A_OPUS'])],
    ['video', 'a.wav', 'RIFF0000AVI LIST'],
    ['video', 'a', '\0\0\0\x20ftypisom'],
    ['video', 'a.mov', '\0\0\0\x08wide'],
    ['midi', 'a.wav', 'MThd'],
    ['midi', 'a.KAR', 'x'],
    ['guitarpro', 'a.bin', '\x18FICHIER GUITAR PRO v5.10'],
    ['sysex', 'a.syx', '\xf0\x43\0\x09\x20\0'],
    ['guitarpro', 'a.gp', `PK\x03\x04${'0'.repeat(26)}Content/`],
    ['lyrics', 'a.lrc', '[00:01.00]La la'],
    ['lyrics', 'a.ChordPro', '[C]La la'],
    ['lyrics', 'A.SRT', '1\n00:00:01,000 --> 00:00:02,000\nLa la\n'],
    ['tracker', 'a.mod', `${'\0'.repeat(1080)}M.K.`],
    ['tracker', 'a.bin', `${'\0'.repeat(1080)}12CH`],
    ['tracker', 'a.bin', 'Extended Module: x'],
    ['tracker', 'a.bin', 'IMPM'],
    ['tracker', 'a.bin', `${'\0'.repeat(44)}SCRM`],
    ['live', 'a.zip', gzipSync('<?xml version="1.0"?><Ableton><LiveSet>')],
    ['clip', 'Riff.alc', gzipSync('<?xml version="1.0"?><Ableton><LiveSet>')],
    ['clip', 'damaged.alc', 'x'],
    ['preset', 'a.adv', gzipSync('<Ableton><Operator/></Ableton>')],
    ['preset', 'a.adg', gzipSync('<?xml version="1.0"?><Ableton><GroupDevicePreset>')],
    ['project', 'a.zip', `PK\x03\x04${'0'.repeat(26)}bloodline.json`],
    ['other', 'a.zip', `PK\x03\x04${'0'.repeat(26)}readme.txt`],
    ['other', 'notes.txt', bytes(0xff, 0xfe, 0x48, 0)],
    ['other', 'cover.png', '\x89PNG'],
    ['other', 'empty', ''],
  ]
  for (const [kind, name, content] of cases) assert.equal(await kindOf(file(name, content)), kind, `${name} as ${kind}`)
})

const sounds = (...contents) => contents.map((content, i) => {
  const name = `${i}.wav`
  return { file: file(name, content), path: name, kind: 'audio' }
})
/** The bytes of the file are its samples. "bad" is a file the browser refuses. */
async function decode(blob) {
  const text = await blob.text()
  if (text === 'bad') throw new DOMException('Unable to decode audio data', 'EncodingError')
  return { rate: 48000, channels: [Float32Array.from(text, (c) => c.charCodeAt(0) / 256)] }
}

test('500 files are decoded two at a time and passed on in order, whatever takes longest', async () => {
  let open = 0
  let most = 0
  const order = []
  const events = []
  const result = await decodeAll(sounds(...Array.from({ length: 500 }, (_, i) => `sound ${i}`)), {
    async decode(blob) {
      most = Math.max(most, ++open)
      if (parseInt(blob.name) % 7 === 0) await new Promise((resolve) => setTimeout(resolve, 1))
      return decode(blob)
    },
    async each({ index }) {
      await null
      open--
      order.push(index)
    },
    progress: (event) => events.push(event),
  })
  assert.deepEqual(result, { done: 500, problems: [], stopped: false })
  assert.deepEqual(order, Array.from({ length: 500 }, (_, i) => i))
  assert.equal(most, 2)
  assert.deepEqual(events.at(-1), { index: 499, path: '499.wav', state: 'done', finished: 500, total: 500 })
})

test('broken files are named and the rest is decoded', async () => {
  const files = sounds('one', 'bad', '', 'four', 'bad', 'full')
  files[4].kind = 'video'
  const got = []
  const { done, problems } = await decodeAll(files, {
    decode,
    each({ path }) {
      if (path === '5.wav') throw Error('the project is full')
      got.push(path)
    },
  })
  assert.equal(done, 2)
  assert.deepEqual(got, ['0.wav', '3.wav'])
  assert.deepEqual(problems.map(({ message }) => message), [
    '1.wav was not imported: it is damaged, or the browser cannot read this kind of file.',
    '2.wav was not imported: the file is empty.',
    '4.wav was not imported: it has no sound, or the browser cannot read the sound of this kind of video.',
    '5.wav was not imported: the project is full.',
  ])
})

test('the same sound is recognised under another name', async () => {
  const same = []
  await decodeAll(sounds('kick', 'snare', 'kick', 'kick'), { decode, each: ({ sameAs }) => { same.push(sameAs) } })
  assert.deepEqual(same, [undefined, undefined, 0, 0])
})

test('after stopping nothing more is decoded or passed on', async () => {
  const stop = new AbortController()
  let decoded = 0
  const got = []
  const result = await decodeAll(sounds('a', 'b', 'c', 'd', 'e', 'f'), {
    decode: (blob) => (decoded++, decode(blob)),
    each({ index }) {
      got.push(index)
      if (index === 1) stop.abort()
    },
    signal: stop.signal,
  })
  assert.deepEqual(got, [0, 1])
  assert.ok(decoded <= 3)
  assert.deepEqual(result, { done: 2, problems: [], stopped: true })
})
