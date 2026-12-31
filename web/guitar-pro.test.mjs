import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crc32, deflateRawSync } from 'node:zlib'
import { packDawprojectStream } from './dawproject-import.js'
import { readGuitarPro } from './guitar-pro.js'

test('an older file goes on as it is, and the song is taken out of a newer one', async () => {
  const old = new File(['\x18FICHIER GUITAR PRO v5.10'], 'a.gp5')
  assert.equal(new TextDecoder().decode(await readGuitarPro(old)), '\x18FICHIER GUITAR PRO v5.10')
  // Any ZIP writer will do; this one can name its audio as it likes.
  const zip = await packDawprojectStream({ projectXml: '<x/>', audioEntries: [{ path: 'Content/score.gpif', load: async () => new TextEncoder().encode('<GPIF/>') }] })
  assert.equal(new TextDecoder().decode(await readGuitarPro(zip)), '<GPIF/>')
})

test('a file with the sizes behind its song the wrong way round, as Guitar Pro writes them, is read', async () => {
  const song = Buffer.from(`<GPIF>${' '.repeat(200)}</GPIF>`), data = deflateRawSync(song), name = Buffer.from('Content/score.gpif')
  const words = (...xs) => Buffer.from(Uint32Array.from(xs).buffer), pairs = (...xs) => Buffer.from(Uint16Array.from(xs).buffer)
  // Bit 3 says that the check sum and the sizes stand behind the data.
  const about = Buffer.concat([pairs(20, 8, 8, 0, 0), words(0, 0, 0), pairs(name.length, 0)])
  const file = (first, second, sum = crc32(song)) => {
    const start = Buffer.concat([Buffer.from('PK\x03\x04'), about, name, data, Buffer.from('PK\x07\x08'), words(sum, first, second)])
    const place = Buffer.concat([Buffer.from('PK\x01\x02\x14\0'), pairs(20, 8, 8, 0, 0), words(crc32(song), data.length, song.length), pairs(name.length, 0, 0, 0, 0), words(0, 0), name])
    return new File([start, place, Buffer.from('PK\x05\x06'), pairs(0, 0, 1, 1), words(place.length, start.length), pairs(0)], 'a.gp')
  }
  assert.deepEqual(Buffer.from(await readGuitarPro(file(data.length, song.length))), song)
  assert.deepEqual(Buffer.from(await readGuitarPro(file(song.length, data.length))), song)
  await assert.rejects(readGuitarPro(file(song.length, data.length + 1)), /the file is damaged/)
})

test('a damaged file and one without a song say so', async () => {
  await assert.rejects(readGuitarPro(new File(['PK and nothing more'], 'a.gp')), /the file is damaged/)
  await assert.rejects(readGuitarPro(await packDawprojectStream({ projectXml: '<x/>' })), /there is no song in it/)
})
