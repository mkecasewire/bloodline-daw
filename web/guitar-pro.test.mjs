import assert from 'node:assert/strict'
import { test } from 'node:test'
import { packDawprojectStream } from './dawproject-import.js'
import { readGuitarPro } from './guitar-pro.js'

test('an older file goes on as it is, and the song is taken out of a newer one', async () => {
  const old = new File(['\x18FICHIER GUITAR PRO v5.10'], 'a.gp5')
  assert.equal(new TextDecoder().decode(await readGuitarPro(old)), '\x18FICHIER GUITAR PRO v5.10')
  // Any ZIP writer will do; this one can name its audio as it likes.
  const zip = await packDawprojectStream({ projectXml: '<x/>', audioEntries: [{ path: 'Content/score.gpif', load: async () => new TextEncoder().encode('<GPIF/>') }] })
  assert.equal(new TextDecoder().decode(await readGuitarPro(zip)), '<GPIF/>')
})

test('a damaged file and one without a song say so', async () => {
  await assert.rejects(readGuitarPro(new File(['PK and nothing more'], 'a.gp')), /the file is damaged/)
  await assert.rejects(readGuitarPro(await packDawprojectStream({ projectXml: '<x/>' })), /there is no song in it/)
})
