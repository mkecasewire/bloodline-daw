import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { gather } from './gather.js'
import { connectHydrogen, findHydrogen, findRecordings, openHydrogenFile, unpackKit, withKits } from './hydrogen.js'

// One entry of a TAR, made up here.
function entry(name, body = '', { kind = '0', magic = 'ustar\x0000', prefix = '', size } = {}) {
  const data = Buffer.from(body)
  const head = Buffer.alloc(512)
  head.write(name, 0)
  head.write((size ?? data.length).toString(8).padStart(11, '0'), 124)
  head.write('        ', 148)
  head.write(kind, 156)
  head.write(magic, 257, 'latin1')
  head.write(prefix, 345)
  head.write(`${head.reduce((all, b) => all + b, 0).toString(8).padStart(6, '0')}\0 `, 148)
  return Buffer.concat([head, data, Buffer.alloc((512 - (data.length % 512)) % 512)])
}

const tar = (...entries) => Buffer.concat([...entries, Buffer.alloc(1024)])
const kit = (bytes, name = 'Mine.h2drumkit') => new File([bytes], name)
const paths = (files) => files.map((file) => file.webkitRelativePath || file.name)
const XML = '<drumkit_info><name>Mine</name></drumkit_info>'
const SONG = new File(['<song/>'], 'Tune.h2song')

test('a kit opens plain and packed with gzip, and names its recordings from its own folder', async () => {
  const bytes = tar(entry('Mine/', '', { kind: '5' }), entry('Mine/drumkit.xml', XML), entry('Mine/kick.wav', 'kick'), entry('Mine/old/kick.wav', 'old'), entry('Mine/._kick.wav', 'x'))
  for (const file of [kit(bytes), kit(gzipSync(bytes), 'Mine.H2DRUMKIT')]) {
    const opened = await openHydrogenFile([file])
    assert.equal(opened.kit, true)
    assert.equal(opened.name, 'Mine')
    assert.equal(new TextDecoder().decode(opened.bytes), XML)
    assert.deepEqual(paths(opened.files), ['Mine/drumkit.xml', 'Mine/kick.wav', 'Mine/old/kick.wav'])
    const found = new Map()
    findRecordings(['kick.wav', 'old/kick.wav', 'gone.wav'], found, opened.files, opened.folder)
    assert.deepEqual([...found].map(([i, file]) => [i, file.webkitRelativePath]), [[0, 'Mine/kick.wav'], [1, 'Mine/old/kick.wav']])
    assert.equal(await found.get(0).text(), 'kick')
  }
})

test('long names of a TAR are read in all three forms', async () => {
  const long = `${'folder/'.repeat(18)}snare.wav`
  const line = ` path=${long}\n`
  const pax = `${line.length + 3}${line}`
  assert.deepEqual(paths(await unpackKit(kit(tar(
    entry('snare.wav', 'a', { prefix: 'Mine/deep' }),
    entry('././@LongLink', `${long}\0`, { kind: 'L', magic: 'ustar  \0' }), entry('cut', 'b', { magic: 'ustar  \0' }),
    entry('PaxHeaders/x', pax, { kind: 'x' }), entry('cut', 'c'), entry('./last.wav', 'd'),
  )))), ['Mine/deep/snare.wav', long, long, 'last.wav'])
})

test('a path that leads outside refuses the kit, and links are passed over', async () => {
  for (const name of ['../evil.wav', 'Mine/../../evil.wav', '/etc/evil.wav', 'C:\\evil.wav', 'Mine\\..\\evil.wav']) {
    await assert.rejects(openHydrogenFile([kit(tar(entry('drumkit.xml', XML), entry(name, 'x')))]), /outside its own folder/, name)
  }
  assert.deepEqual(paths(await unpackKit(kit(tar(entry('drumkit.xml', XML), entry('link.wav', '', { kind: '2' }))))), ['drumkit.xml'])
})

test('a damaged or huge kit is refused with a sentence', async () => {
  const bytes = tar(entry('drumkit.xml', XML), entry('kick.wav', 'x'.repeat(600)))
  await assert.rejects(unpackKit(kit('no kit at all')), /damaged or not a TAR/)
  await assert.rejects(unpackKit(kit(bytes.subarray(0, 1700))), /damaged or not a TAR/)
  await assert.rejects(unpackKit(kit(gzipSync(bytes).subarray(0, 60))), /cannot be unpacked/)
  await assert.rejects(unpackKit(kit(tar(entry('a.wav', 'x', { size: 8 ** 10 })))), /damaged or not a TAR/)
  const wrong = Buffer.from(bytes)
  wrong[3] ^= 1
  await assert.rejects(unpackKit(kit(wrong)), /damaged or not a TAR/)
  await assert.rejects(unpackKit(kit(Buffer.concat(Array(5001).fill(entry('a.wav'))))), /more than 5000 files/)
  await assert.rejects(openHydrogenFile([kit(tar(entry('kick.wav', 'x')))]), /no drumkit.xml/)
  // Small when packed, and too much when unpacked.
  const block = Buffer.alloc(2 ** 20)
  await assert.rejects(unpackKit(kit(Buffer.concat(Array(513).fill(gzipSync(block))))), /512 MiB/)
})

test('a song finds its recordings in kits and folders beside it', async () => {
  const one = kit(tar(entry('Mine/drumkit.xml', XML), entry('Mine/kick.wav', 'mine')))
  const other = kit(tar(entry('Other/drumkit.xml', XML), entry('Other/kick.wav', 'other')), 'Other.h2drumkit')
  const { kit: isKit, name, files, folder } = await openHydrogenFile([one, SONG, other])
  assert.deepEqual([isKit, name], [false, 'Tune'])
  const found = new Map()
  findRecordings(['Other/kick.wav', 'Mine/kick.wav', 'Third/kick.wav'], found, files, folder)
  assert.deepEqual(await Promise.all([...found].map(async ([i, file]) => [i, await file.text()])), [[0, 'other'], [1, 'mine']])
  assert.equal((await withKits([one, new File(['x'], 'snare.wav')])).length, 3)
})

test('only one song or kit opens at a time, and other files are left alone', () => {
  const xml = new File([XML], 'drumkit.xml')
  assert.equal(findHydrogen([new File([''], 'a.wav')]), undefined)
  assert.equal(findHydrogen([xml]), xml)
  assert.equal(findHydrogen([xml, xml]), undefined)
  assert.throws(() => findHydrogen([SONG, SONG]), /at a time/)
})

test('songs and kits among dropped files are known by their name', async () => {
  const { files } = await gather([SONG, kit(gzipSync(tar(entry('drumkit.xml', XML)))), kit(tar(entry('drumkit.xml', XML)))])
  assert.deepEqual(files.map((file) => file.kind), ['hydrogen', 'hydrogen', 'hydrogen'])
})

test('a song holds the open one until it is there and Cancel lets go of it, but a kit is added to the open song', async () => {
  const exports = { app_hydrogen_open: () => 1, app_hydrogen_needs: () => 0, app_hydrogen_found: () => 1, app_hydrogen_build: () => 1 }
  const log = []
  const jobs = []
  let forget
  const hydrogen = connectHydrogen({
    app: () => ({ exports, handle: 1, wake() {} }),
    lend: (_, texts, use) => use(...texts.flatMap((text) => [0, text.length])),
    pull: () => new TextEncoder().encode('[]'),
    status() {},
    enqueue: (job) => { log.push('added'); jobs.push(job) },
    importSong: (job, stop) => { log.push('held'); jobs.push(job); forget = stop },
    buildSet: async (_, build, problem, { cancelled }) => log.push(cancelled() ? 'cancelled' : 'built'),
  })
  await hydrogen.open([SONG])
  hydrogen.ask(1)
  forget()
  await jobs.pop()()
  await hydrogen.open([SONG])
  hydrogen.ask(1)
  await jobs.pop()()
  await hydrogen.open([new File([entry('Kit/drumkit.xml', '<drumkit_info/>')], 'Kit.h2drumkit')])
  hydrogen.ask(1)
  await jobs.pop()()
  // The one that was cancelled does not even begin.
  assert.deepEqual(log, ['held', 'held', 'built', 'added', 'built'])
})
