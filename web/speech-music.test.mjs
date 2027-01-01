import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSpeechMusic, speechNotes } from './speech-music.js'

test('speech music sends only the clip in mono at 16 kHz, cancels old jobs and refuses long clips before reading', async () => {
  const buffer = new ArrayBuffer(2 << 20)
  const notes = [1, 2, 0.35, 0.1, 64, 0.8]
  const replies = [], warnings = []
  let reads = 0, jobs = 0, next = 16, worker
  const x = {
    memory: { buffer },
    blood_alloc(n) {
      const ptr = next
      next += Math.ceil(n / 16) * 16
      return ptr
    },
    blood_free() {},
    app_clip_source(h, clip, ptr) {
      new Float64Array(buffer, ptr, 3).set([4, 1, clip === 10 ? 3600 : 0.5])
      return 3
    },
    speech_notes(ptr, n, out, room) {
      jobs++
      assert.equal(n, 8000)
      assert.equal(room, 189000)
      assert.ok(Math.abs(new Float32Array(buffer, ptr, n)[4000] - 0.5) < 0.001)
      new Float64Array(buffer, out, notes.length).set(notes)
      return notes.length
    },
    app_speech_notes(h, clip, ptr, n) { replies.push([clip, ...new Float64Array(buffer, ptr, n)]) },
  }
  const left = new Float32Array(64000).fill(0.75, 16000, 32000)
  const right = new Float32Array(64000).fill(0.25, 16000, 32000)
  const music = createSpeechMusic({
    ui: () => ({ exports: x, handle: 1n, wake() {} }),
    store: { async samplePart(id, from, to) {
      reads++
      assert.deepEqual([id, from, to], [4, 1, 1.5])
      return { rate: 32000, at: 16000, channels: [left, right] }
    } },
    report: text => warnings.push(text),
    start: () => worker = {
      postMessage(audio, transfer) { this.audio = structuredClone(audio, { transfer }) },
      terminate() { this.ended = true },
    },
  })
  await music.listen(8)
  music.stop()
  assert.ok(worker.ended)
  worker.onmessage({ data: { words: Float64Array.of(42) } })
  await music.listen(9)
  worker.onmessage({ data: { words: speechNotes(x, worker.audio) } })
  assert.equal(jobs, 1)
  assert.ok(worker.ended)
  assert.equal(left[16000], 0.75)
  await music.listen(10)
  assert.equal(reads, 2)
  assert.deepEqual(replies, [[9, ...notes], [10]])
  assert.match(warnings[0], /two minutes/)
})
