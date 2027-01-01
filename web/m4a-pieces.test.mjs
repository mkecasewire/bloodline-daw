import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { m4a } from './encode.js'
import { m4aSource } from './m4a-pieces.js'

test('two minutes of AAC match a whole M4A after priming, reading bounded pages', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'm4a-pieces-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'tone.m4a')
  const ffmpeg = (args, input) => spawnSync('ffmpeg', ['-v', 'error', ...args], { input })
  const made = ffmpeg(['-f', 'lavfi', '-i', 'sine=frequency=731:sample_rate=48000:duration=120', '-c:a', 'aac', path])
  if (made.error?.code === 'ENOENT' || made.stderr?.toString().includes('Unknown encoder')) return t.skip('Needs ffmpeg with AAC')
  assert.equal(made.status, 0, made.stderr.toString())
  const blob = new Blob([await readFile(path)])
  let largest = 0
  const source = await m4aSource({
    size: blob.size,
    slice(start, end) {
      largest = Math.max(largest, end - start)
      return blob.slice(start, end)
    },
  })
  assert.equal(source.config.codec, 'mp4a.40.2')
  assert.equal(source.config.sampleRate, 48000)
  assert.equal(source.config.numberOfChannels, 1)
  assert.equal(source.frames, 120 * 48000)
  assert.equal(source.skip, 1024)
  // Only the reference decoder needs ADTS headers. Feed the same raw AAC packets to it in order.
  const packets = []
  for await (const packet of source.packets()) {
    const n = packet.length + 7
    packets.push(Buffer.from([0xff, 0xf1, 0x4c, 0x40 | n >> 11, n >> 3, (n << 5) | 31, 0xfc]), packet)
  }
  assert.ok(largest <= 256 * 1024 && largest < blob.size)
  const hash = (args, input) => {
    const result = ffmpeg([...args, '-c:a', 'pcm_f32le', '-f', 'hash', '-'], input)
    assert.equal(result.status, 0, result.stderr.toString())
    return result.stdout.toString()
  }
  assert.equal(hash(['-i', path]), hash(['-f', 'aac', '-i', '-', '-af', 'atrim=start_sample=1024'], Buffer.concat(packets)))
})

test('M4A exports honour both trims, a short last chunk and the bounds of mdat', async () => {
  const packets = Array.from({ length: 67 }, (_, i) => Buffer.alloc(i + 1, i))
  const frames = 66 * 1024 - 17
  const file = await m4a(packets, frames, 1024, 44100, 128000, Uint8Array.of(0x12, 0x10), 'Example')
  const source = await m4aSource(file)
  assert.equal(source.frames, frames)
  assert.equal(source.skip, 1024)
  assert.equal(source.config.numberOfChannels, 2)
  let i = 0
  for await (const packet of source.packets()) assert.ok(packets[i++].equals(packet))
  assert.equal(i, packets.length)
  const bytes = Buffer.from(await file.arrayBuffer())
  bytes.writeUInt32BE(0, bytes.indexOf('stco') + 12)
  const damaged = await m4aSource(new Blob([bytes]))
  await assert.rejects(damaged.packets().next(), /incomplete M4A/)
  assert.equal(await m4aSource(new Blob(['Not an M4A file'])), null)
})
