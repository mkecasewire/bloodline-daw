import assert from 'node:assert/strict'
import test from 'node:test'
import { unpackProject } from '../web/bundle.js'
import { fixture } from './fixture.mjs'
import { address, download, checkSize, MAX_BYTES, checkAudio } from './source.js'

test('only fetch same-origin project files, with no credentials or redirects', async () => {
  const base = 'https://example.org/player/'
  for (const path of ['https://bad.test/music.bloodline', '//bad.test/a.bloodline', 'data:,.bloodline',
    'javascript:foo.bloodline', 'blob:https://example.org/a.bloodline', 'https://user@example.org/a.bloodline', '../app.js']) {
    assert.throws(() => address(path, base))
  }
  const url = address('../song.bloodline', base)
  const body = await download(url, undefined, async (request, options) => {
    assert.equal(request.href, 'https://example.org/song.bloodline')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    assert.equal(options.mode, 'same-origin')
    return new Response('audio')
  })
  assert.equal(await body.text(), 'audio')
})

test('reject oversized local files, declared sizes and streams that outgrow their header', async () => {
  assert.throws(() => checkSize(MAX_BYTES + 1), /too large/)
  const url = new URL('https://example.org/project.bloodline')
  await assert.rejects(download(url, undefined, async () => new Response('', {
    headers: { 'Content-Length': MAX_BYTES + 1 },
  })), /too large/)
  const block = new Uint8Array(1024 * 1024)
  let cancelled = false
  const body = new ReadableStream({ pull(c) { c.enqueue(block) }, cancel() { cancelled = true } })
  await assert.rejects(download(url, undefined, async () => new Response(body, {
    headers: { 'Content-Length': 1 },
  })), /too large/)
  assert(cancelled)
})

test('a damaged archive and a missing or mismatched sample cannot play', async () => {
  const blob = await fixture()
  const bytes = new Uint8Array(await blob.arrayBuffer())
  bytes[bytes.length >> 1] ^= 1
  await assert.rejects(unpackProject(new Blob([bytes])), /damaged|checksum/i)
  const { json, samples } = await unpackProject(blob)
  const file = JSON.parse(new TextDecoder().decode(json))
  checkAudio(file.samples, samples)
  const sample = samples.get(file.samples[0].id)
  sample.channels[0][0] = NaN
  assert.throws(() => checkAudio(file.samples, samples))
  sample.channels[0][0] = 0
  sample.rate++
  assert.throws(() => checkAudio(file.samples, samples))
  samples.clear()
  assert.throws(() => checkAudio(file.samples, samples))
})
