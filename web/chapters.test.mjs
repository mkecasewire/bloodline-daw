import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chapterText, levelSpeech } from './chapters.js'
import { encodeWav, measureAudio } from './wav.js'

test('chapter list for pasting uses whole seconds and one line per chapter', () => {
  assert.equal(chapterText([{ name: 'Start', start_s: 0 }, { name: 'Part\n2', start_s: 3723.92 }]),
    '00:00:00 Start\n01:02:03 Part 2')
})

const rate = 24000
function conversation(noise = 0.00001) {
  const voice = (frequency) => Float32Array.from({ length: rate }, (_, i) =>
    (i < rate * 0.4 ? noise : 0.08) * Math.sin(2 * Math.PI * frequency * i / rate))
  const host = voice(195)
  const guest = voice(232)
  return { frames: 2 * rate, blocks: [[host, host.slice()], [guest, guest.slice()]] }
}

test('two speakers reach the podcast and audiobook goals and a noisy room fails', async () => {
  for (const goal of ['podcast', 'mono', 'book']) {
    const mix = conversation()
    const report = levelSpeech(mix, rate, goal, measureAudio)
    assert.match(report.speech, /goal met/)
    if (goal === 'book') {
      assert.ok(report.peakDb < -3)
      const energy = mix.blocks.reduce((sum, [left]) => left.reduce((a, x) => a + x * x, sum), 0)
      assert.ok(Math.abs(10 * Math.log10(energy / mix.frames) + 20.5) < 0.01)
    } else assert.ok(Math.abs(report.lufs + (goal === 'mono' ? 19 : 16)) < 0.1)
    if (goal === 'mono') {
      const file = Buffer.concat(await encodeWav(mix, rate))
      assert.equal(file.readUInt16LE(22), 1)
      assert.equal(file.length, 44 + mix.frames * 3)
    }
  }
  assert.match(levelSpeech(conversation(0.005), rate, 'book', measureAudio).speech, /goal missed/)
})
