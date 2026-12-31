import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { matchReaper, turned, reaperDrop, reaperProject } from './reaper.js'

const rpp = '<REAPER_PROJECT 0.1\n  TEMPO 120 4 4\n>\n'
const file = (path, body = '') => Object.assign(new File([body], path.split('/').at(-1)), { webkitRelativePath: path })

test('one project alone, or with files from a folder, keeps its original bytes', async () => {
  const project = file('Session/My song.RPP', rpp)
  const expected = { name: 'My song', bytes: new TextEncoder().encode(rpp), files: [] }
  assert.deepEqual(await reaperProject([project]), expected)
  const audio = file('Session/Media/声.wav')
  const result = await reaperProject([audio, project])
  assert.deepEqual(result, { ...expected, files: [audio] })
  assert.equal(result.files[0], audio)
  await assert.rejects(reaperProject([audio]), /one REAPER project/)
  await assert.rejects(reaperProject([project, file('Other.rpp')]), /one REAPER project/)
  await assert.rejects(reaperProject([{ name: 'huge.rpp', size: 32 * 1024 * 1024 + 1 }]), /32 MiB/)
})

test('only supplied files match, by the longest unique suffix, without visiting project paths', () => {
  const a = file('Song/Kit 1/Kick.wav')
  const b = file('Song/Kit 2/kick.WAV')
  const c = file('Song/Voix/Été.wav')
  const wanted = [
    'D:\\Studio\\Kit 2\\kick.wav', '/tmp/Kit 1/kick.wav', 'kick.wav', '../Voix/E\u0301te\u0301.wav',
    'missing.wav', 'https://example.org/Été.wav', 'file:///Été.wav', 'bad\0/Été.wav', 'Voix/',
  ]
  for (const files of [[a, b, c], [b, c, a]]) {
    const found = matchReaper(files, wanted)
    assert.equal(found[0], b)
    assert.equal(found[1], a)
    assert.equal(found[2], undefined)
    assert.equal(found[3], c)
    assert.deepEqual(found.slice(4), Array(5).fill(undefined))
  }
})

test('one offered recording can only fill its unique best project path, regardless of order', () => {
  const kick = file('Song/kick/take.wav')
  const paths = ['kick/take.wav', 'snare/take.wav']
  assert.deepEqual(matchReaper([kick], paths), [kick, undefined])
  assert.deepEqual(matchReaper([kick], paths.toReversed()), [undefined, kick])
  assert.deepEqual(matchReaper([file('take.wav')], paths), [undefined, undefined])
  assert.deepEqual(matchReaper([kick], ['A/kick/take.wav', 'B/kick/take.wav']), [undefined, undefined])
})

test('a dropped directory is read to the last batch and keeps its subfolders', async () => {
  const entry = (name, body) => ({ name, isFile: true, file: (done) => done(new File([body], name)) })
  const folder = (name, ...batches) => ({
    name, isDirectory: true, createReader: () => ({ readEntries: (done) => done(batches.shift() ?? []) }),
  })
  const root = folder('Work', [entry('Mix.rpp', rpp)], [folder('Media', [entry('vox.wav', 'take')])])
  const { name, files } = await reaperProject(await reaperDrop([root]))
  assert.equal(name, 'Mix')
  assert.equal(files[0].webkitRelativePath, 'Work/Media/vox.wav')
  assert.equal(matchReaper(files, ['vox.wav'])[0], files[0])
  const failed = { name: 'locked', isFile: true, file: (_, reject) => reject(Error('unreadable')) }
  await assert.rejects(reaperDrop([failed]), /unreadable/)
})

// Small ZIP32 fixtures. gzip supplies both the raw deflate bytes and their CRC on Node 20.
function archive(entries) {
  const local = []
  const directory = []
  let offset = 0
  for (const [path, text, deflate = false, descriptor = false] of entries) {
    const name = Buffer.from(path)
    const bytes = Buffer.from(text)
    const gzip = gzipSync(bytes)
    const data = deflate ? gzip.subarray(10, -8) : bytes
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(descriptor ? 0x808 : 0x800, 6)
    header.writeUInt16LE(deflate ? 8 : 0, 8)
    header.writeUInt32LE(gzip.readUInt32LE(gzip.length - 8), 14)
    header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(bytes.length, 22)
    header.writeUInt16LE(name.length, 26)
    const record = Buffer.alloc(46)
    record.writeUInt32LE(0x02014b50)
    header.copy(record, 6, 4)
    record.writeUInt32LE(offset, 42)
    directory.push(record, name)
    local.push(header, name, data)
    offset += 30 + name.length + data.length
    if (descriptor) {
      local.push(Buffer.from([80, 75, 7, 8]), Buffer.from(header.subarray(14, 26)))
      header.fill(0, 14, 26)
      offset += 16
    }
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(Buffer.concat(directory).length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, ...directory, end])
}

const open = (bytes) => reaperProject([file('song.ZIP', bytes)])

test('ZIP import reads stored and deflated files, retaining names and skipping Mac metadata', async () => {
  const zip = archive([
    ['Song/', ''], ['Song/Étude.rpp', rpp, true], ['__MACOSX/Song/._Étude.rpp', 'metadata'],
    ['Song/A/take.wav', 'one'], ['Song/B/take.wav', 'two'.repeat(50000), true, true],
  ])
  const { name, bytes, files } = await open(zip)
  assert.equal(name, 'Étude')
  assert.equal(new TextDecoder().decode(bytes), rpp)
  assert.equal(files.length, 2)
  const [a, b] = matchReaper(files, ['A/take.wav', 'B/take.wav'])
  assert.equal(a.name, 'take.wav')
  assert.equal(await a.text(), 'one')
  assert.equal(await b.text(), 'two'.repeat(50000))
})

test('a ZIP cannot supply an absolute, traversing, duplicated or damaged entry', async () => {
  for (const name of ['/foo', '..\\foo', 'a/../foo', 'C:/foo', 'bad\0name', 'song.rpp']) {
    await assert.rejects(open(archive([['song.rpp', rpp], [name, '']])), /ZIP/)
  }
  const zip = archive([['song.rpp', rpp]])
  for (const length of [0, 21, zip.length - 1]) await assert.rejects(open(zip.subarray(0, length)), /ZIP/)
  for (const at of [0, 30, 38, zip.length - 22 - 46 - 8, zip.length - 6]) {
    const damaged = Buffer.from(zip)
    damaged[at] ^= 1
    await assert.rejects(open(damaged), /ZIP/)
  }
  const streamed = archive([['song.rpp', rpp, true, true]])
  streamed[streamed.readUInt32LE(streamed.length - 6) - 1] ^= 1
  await assert.rejects(open(streamed), /ZIP/)
})

test('ZIP limits apply to the declared sizes and to the actual decompressed stream', async () => {
  const zip = archive([['song.rpp', rpp.repeat(10000), true]])
  const directory = zip.readUInt32LE(zip.length - 6)
  for (const size of [33 * 1024 * 1024, 0xffffffff, 10]) {
    zip.writeUInt32LE(size, 22)
    zip.writeUInt32LE(size, directory + 24)
    await assert.rejects(open(zip), /MiB|ZIP/)
  }
})

test('a recording that also plays backwards is found for both, and turned round without changing the first', () => {
  const [take, other] = [new File(['a'], 'take.wav'), new File(['b'], 'other.wav')]
  assert.deepEqual(matchReaper([take, other], ['A/take.wav', 'other.wav', 'A/take.wav']), [take, other, take])
  const sample = { rate: 8000, channels: [Float32Array.of(1, 2, 3), Float32Array.of(4, 5, 6)] }
  assert.deepEqual(turned(sample), { rate: 8000, channels: [Float32Array.of(3, 2, 1), Float32Array.of(6, 5, 4)] })
  assert.deepEqual(sample.channels[0], Float32Array.of(1, 2, 3))
})
