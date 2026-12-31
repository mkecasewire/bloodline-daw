// Run after `node tools/build.mjs app`: node --test web/score.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { crc32, deflateRawSync } from 'node:zlib'
import { connectFolders } from './folders.js'
import { kindOf } from './gather.js'
import { readScore } from './score.js'
import { instantiate, lend, pull } from './wasm.js'

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Flöte</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes>
<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration></note></measure></part></score-partwise>`
const CONTAINER = '<?xml version="1.0"?><container><rootfiles><rootfile media-type="x" full-path="music/a &amp; b.xml"/><rootfile full-path="cover.png"/></rootfiles></container>'
const text = (bytes) => new TextDecoder().decode(bytes)

/** A ZIP file of [path, content]. `edit` may damage the packed bytes of each. */
function zip(entries, edit = (data) => data) {
  const parts = []
  const list = []
  let at = 0
  for (const [path, content] of entries) {
    const name = Buffer.from(path)
    const plain = Buffer.from(content)
    const data = edit(deflateRawSync(plain))
    const about = Buffer.alloc(26)
    about.writeUInt16LE(20, 0)
    about.writeUInt16LE(8, 4)
    about.writeUInt32LE(crc32(plain), 10)
    about.writeUInt32LE(data.length, 14)
    about.writeUInt32LE(plain.length, 18)
    about.writeUInt16LE(name.length, 22)
    parts.push(Buffer.from('PK\x03\x04'), about, name, data)
    const place = Buffer.alloc(14)
    place.writeUInt32LE(at, 10)
    list.push(Buffer.from('PK\x01\x02\x14\0'), about, place, name)
    at += 30 + name.length + data.length
  }
  const directory = Buffer.concat(list)
  const end = Buffer.alloc(18)
  end.writeUInt16LE(entries.length, 4)
  end.writeUInt16LE(entries.length, 6)
  end.writeUInt32LE(directory.length, 8)
  end.writeUInt32LE(at, 12)
  return Buffer.concat([...parts, directory, Buffer.from('PK\x05\x06'), end])
}

test('sheet music is known by its name or its first bytes', async () => {
  const packed = zip([['META-INF/container.xml', CONTAINER], ['music/a & b.xml', XML]])
  const wide = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(XML, 'utf16le')])
  for (const [kind, name, content] of [['score', 'a.musicxml', XML], ['score', 'a.xml', XML], ['score', 'a.MXL', packed], ['score', 'a.xml', wide], ['other', 'a.xml', '<html/>'], ['other', 'a.zip', packed]]) {
    assert.equal(await kindOf(new File([content], name)), kind, name)
  }
})

test('packed sheet music and other encodings are read as UTF-8', async () => {
  const read = async (content) => text(await readScore(new Blob([content])))
  assert.equal(await read(XML), XML)
  assert.equal(await read(zip([['cover.png', 'x'], ['META-INF/container.xml', CONTAINER], ['other.xml', '<a/>'], ['music/a & b.xml', XML]])), XML)
  assert.equal(await read(zip([['META-INF/x.xml', '<a/>'], ['score.xml', XML]])), XML)
  assert.equal(await read(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(XML, 'utf16le')])), XML)
  assert.equal(await read(Buffer.from(XML, 'utf16le').swap16()), XML)
  const old = XML.replace('UTF-8', 'ISO-8859-1')
  assert.equal(await read(Buffer.from(old, 'latin1')), old)
})

test('scores of MuseScore are known and unpacked, without their pictures and parts', async () => {
  const score = '<?xml version="1.0"?><museScore version="4.20"><Score/></museScore>'
  const named = '<container><rootfiles><rootfile full-path="My song.mscx"/></rootfiles></container>'
  const parts = [['Excerpts/a/a.mscx', '<a/>'], ['score_style.mss', '<b/>'], ['My song.mscx', score]]
  for (const packed of [zip(parts), zip([['META-INF/container.xml', named], ...parts])]) assert.equal(text(await readScore(new Blob([packed]))), score)
  for (const [name, content] of [['a.mscz', zip(parts)], ['a.mscx', score], ['a.xml', score]]) assert.equal(await kindOf(new File([content], name)), 'score', name)
})

test('damaged and oversized packed files are refused with a sentence', async () => {
  const refuses = (content, reason) => assert.rejects(readScore(new Blob([content])), { message: reason })
  const good = zip([['score.xml', XML]])
  await refuses(good.subarray(0, good.length - 1), 'the packed file is damaged')
  await refuses(zip([['score.xml', XML]], (data) => data.fill(0xff, 20, 40)), 'the packed file is damaged')
  await refuses(zip([['readme.txt', 'x']]), 'there is no sheet music in it')
  await refuses(zip([['score.xml', Buffer.alloc(33 * 2 ** 20, 32)]]), 'it is larger than 32 MB')
  await refuses(Buffer.alloc(33 * 2 ** 20, 32), 'it is larger than 32 MB')
  // It says that it is small and unfolds into more.
  const bomb = zip([['score.xml', Buffer.alloc(2 ** 20, 32)]])
  for (const at of [22, bomb.indexOf('PK\x01\x02') + 24]) bomb.writeUInt32LE(1000, at)
  await refuses(bomb, 'the packed file is damaged')
  await refuses(XML.replace('UTF-8', 'x-none'), 'its letters are written in a way that the browser does not know')
})

test('a dropped file opens the preview where it was dropped, and one at a time', async () => {
  const did = []
  let work
  const folders = connectFolders({
    picker: new EventTarget(), enqueue: (run) => (work = run()), status() {}, show: (message) => did.push(message),
    importScore: async (file, x, y) => did.push([file.name, x, y]),
  })
  folders.start([new File([XML], 'a.musicxml'), new File([XML], 'b.musicxml')], [10, 20])
  await work
  assert.deepEqual(did, [['a.musicxml', 10, 20], 'Imported 0 files.\nb.musicxml was skipped: open sheet music one file at a time.'])
})

test('the app shows sheet music before it changes the song, and refuses the rest', async () => {
  const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url))))
  const h = x.open_surface(1440, 900, 0)
  const open = (bytes) => lend(x, [new TextEncoder().encode('tune'), bytes], (...slices) => x.app_score_open(h, ...slices, -1, -1))
  const save = () => JSON.parse(text(pull(x, Uint8Array, (ptr, size) => x.app_save(h, ptr, size))))
  const bytes = await readScore(new Blob([XML]))
  assert.equal(open(bytes.slice(0, 300)), 0)
  assert.equal(open(bytes), 1)
  assert.deepEqual(save().project.tracks, [])
})
