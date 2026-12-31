import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deflateSync } from 'node:zlib'
import { gather } from './gather.js'
import { lmmsProject } from './lmms.js'

const xml = '<?xml version="1.0"?>\n<!DOCTYPE lmms-project>\n<lmms-project><song/></lmms-project>'
const packed = (body) => {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(body.length)
  return Buffer.concat([length, deflateSync(body)])
}
const text = ({ bytes }) => new TextDecoder().decode(bytes)

test('a project opens plain and packed, under either name, with the files beside it', async () => {
  const audio = new File(['x'], 'kick.wav')
  for (const file of [new File([xml], 'My tune.mmp'), new File([packed(xml)], 'My tune.MMPZ'), new File([xml], 'My tune.mmpz')]) {
    const project = await lmmsProject([audio, file])
    assert.equal(text(project), xml)
    assert.equal(project.name, 'My tune')
    assert.deepEqual(project.files, [audio])
  }
  await assert.rejects(lmmsProject([audio]), /one LMMS project/)
  await assert.rejects(lmmsProject([new File([xml], 'a.mmp'), new File([xml], 'b.mmp')]), /one LMMS project/)
})

test('a damaged or huge project is refused with a sentence', async () => {
  await assert.rejects(lmmsProject([new File([packed(xml).subarray(0, 40)], 'cut.mmpz')]), /cannot be unpacked/)
  await assert.rejects(lmmsProject([{ name: 'huge.mmp', size: 64 * 2 ** 20 + 1 }]), /64 MiB/)
  // Small when packed, and without end when unpacked.
  await assert.rejects(lmmsProject([new File([packed(Buffer.alloc(70 * 2 ** 20))], 'bomb.mmpz')]), /64 MiB/)
})

test('a project among dropped files is known by its name', async () => {
  const { files } = await gather([new File([xml], 'a.mmp'), new File([packed(xml)], 'b.mmpz')])
  assert.deepEqual(files.map((f) => f.kind), ['lmms', 'lmms'])
})
