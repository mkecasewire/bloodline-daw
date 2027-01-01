import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { mp3Source } from './mp3-pieces.js'

test('two minutes of variable-rate MP3 decode exactly like the whole file, including both ends', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mp3-pieces-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'tone.mp3')
  const ffmpeg = (args, input) => spawnSync('ffmpeg', ['-v', 'error', ...args], { input, maxBuffer: 16 << 20 })
  const made = ffmpeg(['-f', 'lavfi', '-i', 'sine=frequency=997:sample_rate=22050:duration=120', '-c:a', 'libmp3lame', '-q:a', '3', file])
  if (made.error?.code === 'ENOENT' || made.stderr?.toString().includes('Unknown encoder')) return t.skip('Needs ffmpeg with libmp3lame')
  assert.equal(made.status, 0, made.stderr.toString())
  const blob = new Blob([await readFile(file)])
  let largest = 0
  const source = await mp3Source({
    size: blob.size,
    slice(start, end) {
      largest = Math.max(largest, end - start)
      return blob.slice(start, end)
    },
  })
  assert.deepEqual(source.config, { codec: 'mp3', sampleRate: 22050, numberOfChannels: 1 })
  assert.equal(source.frames, 120 * 22050)
  assert.equal(source.skip, 576 + 529)
  // Collect only for the independent decoder. A missing frame breaks the bit reservoir and changes the samples.
  const packets = []
  for await (const packet of source.packets()) packets.push(packet)
  assert.ok(largest <= 256 * 1024 && largest < blob.size)
  const decode = (path, input) => {
    const result = ffmpeg(['-i', path, '-f', 'f32le', '-'], input)
    assert.equal(result.status, 0, result.stderr.toString())
    return result.stdout
  }
  const whole = decode(file)
  const decoded = decode('-', Buffer.concat(packets))
  assert.equal(whole.length, source.frames * 4)
  assert.ok(whole.equals(decoded.subarray(source.skip * 4, (source.skip + source.frames) * 4)))
})

test('constant-rate MP3 counts padded and plain frames, skips tags and rejects a partial frame', async () => {
  const frame = extra => {
    const data = new Uint8Array(417 + extra)
    data.set([255, 251, 144 + 2 * extra, 0])
    return data
  }
  const file = new Blob(['ID3', Uint8Array.of(4, 0, 0, 0, 0, 0, 2), 'ab', frame(0), frame(1), 'TAG', new Uint8Array(125)])
  const source = await mp3Source(file)
  assert.equal(source.frames, 2304)
  assert.equal(source.skip, 0)
  const sizes = []
  for await (const packet of source.packets()) sizes.push(packet.length)
  assert.deepEqual(sizes, [417, 418])
  await assert.rejects(mp3Source(file.slice(0, -129)), /incomplete MP3/)
  assert.equal(await mp3Source(new Blob(['RIFF'])), null)
})
