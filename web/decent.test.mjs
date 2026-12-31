import { test } from 'node:test'
import assert from 'node:assert/strict'
import { holdsInstrument, readInstrument, loadSampled } from './sampled.js'
import { zipFiles } from './export-zip.js'
import { readFolders, treeOf } from './sample-folders.js'

const xml = "<DecentSampler><groups><group><sample path='low.wav'/></group></groups></DecentSampler>"

test('a Decent Sampler library opens its preset and names a missing recording', async () => {
  const archive = await zipFiles([{ name: 'Keys/Sound.dspreset', blob: new Blob([xml]) }])
  const library = new File([archive], 'Keys.dslibrary')
  assert(holdsInstrument([library]))
  const { data, source } = await readInstrument([library])
  assert.deepEqual(JSON.parse(new TextDecoder().decode(data)), [{ path: 'Keys/Sound.dspreset', text: xml }])
  const needs = () => ({ name: 'Keys', recordings: [{ path: 'Keys/low.wav' }] })
  await assert.rejects(loadSampled(source, { needs }), /Keys\/low.wav/)
  await assert.rejects(readInstrument([new File(['bad'], 'Broken.dslibrary')]), /ZIP/)
})

test('sample folders offer presets, and only the chosen recording is opened and blended', async () => {
  const list = []
  for await (const entry of readFolders(treeOf(['Top/Keys.dspreset', 'Top/Organ.dslibrary', 'Top/low.wav']))) list.push(...entry.files)
  assert.deepEqual(list, ['Keys.dspreset', 'low.wav', 'Organ.dslibrary'])
  const opened = []
  const lazy = (name) => ({ name, getFile: async () => { opened.push(name); return new File(['recording'], name) } })
  const { source } = await readInstrument([new File([xml], 'Keys.dspreset'), lazy('low.wav'), lazy('other.wav')])
  const data = new Float32Array(64).fill(1, 0, 12)
  const needs = () => ({ name: 'Keys', recordings: [{ path: 'low.wav', name: 'Low', blend: [12, 48, 8] }] })
  const kept = []
  await loadSampled(source, {
    needs, rate: 8000, decode: async () => ({ rate: 8000, channels: [data] }),
    add: async () => 1, store: (_, audio) => kept.push(audio.channels[0]), twin: () => 0,
    finish: () => true, progress: () => {}, cancel: () => {},
  })
  assert.deepEqual(opened, ['low.wav'])
  assert.equal(data[47], 0)
  assert.equal(kept[0][47], 1)
})
