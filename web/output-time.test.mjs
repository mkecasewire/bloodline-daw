import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import { createMidiSender } from './midi-sync.js'
import { toAudioTime } from './note-input.js'
import { heardPosition, outputDelay, outputTimestamp } from './output-time.js'

const LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:150.0) Gecko/20100101 Firefox/150.0'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0'

function browser(t, userAgent) {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent }, configurable: true })
  t.after(() => (before ? Object.defineProperty(globalThis, 'navigator', before) : delete globalThis.navigator))
}

test('Firefox on Linux is never asked for the delay of the speakers, because that can freeze the page', (t) => {
  browser(t, LINUX)
  const context = {
    currentTime: 2,
    get outputLatency() { throw Error('The page froze') },
    getOutputTimestamp() { throw Error('The page froze') },
  }
  assert.equal(outputDelay(context), 0.025)
  const { contextTime, performanceTime } = outputTimestamp(context)
  assert.equal(contextTime, 1.975)
  assert(Math.abs(performanceTime - performance.now()) < 1000)
  assert.equal(outputTimestamp({ currentTime: 0 }).contextTime, 0)
})

test('other browsers say it themselves', (t) => {
  browser(t, WINDOWS)
  const stamp = { contextTime: 1, performanceTime: 5 }
  assert.equal(outputDelay({ outputLatency: 0.04 }), 0.04)
  assert.equal(outputDelay({}), 0)
  assert.equal(outputTimestamp({ getOutputTimestamp: () => stamp }), stamp)
})

test('notes, MIDI ticks and the playhead follow a driver running 0.1% fast for ten minutes', (t) => {
  browser(t, LINUX)
  let ms = 0, ticks = 0, worst = 0
  const clock = {
    state: 'running', sampleRate: 48000, baseLatency: 0, outputLatency: 0.008 + 0.004,
    get currentTime() { return 2 + ms * 1.001 / 1000 },
    getOutputTimestamp() { return { contextTime: this.currentTime - this.outputLatency, performanceTime: 1000 + ms } },
  }
  const context = () => clock
  const player = { playing: () => true, tempo: () => 120, position: () => (clock.currentTime - 2) * 2 }
  const port = {
    send([status], at) {
      if (status !== 0xf8) return
      // 48 ticks per second of sound, heard after the margin and output delay.
      const expected = 1000 + (12 + ticks++ * 1000 / 48) / 1.001
      worst = Math.max(worst, Math.abs(at - expected))
    },
  }
  const sender = createMidiSender({ context, player, outputs: [{ port }] })
  for (; ms <= 600000; ms += 20) {
    sender.update()
    if (ms % 1000) continue
    const heard = (ms * 1.001 - 12) / 1000
    assert.ok(Math.abs(toAudioTime(context, 1000 + ms) - (2 + heard)) < 1e-9)
    assert.ok(Math.abs(heardPosition(clock, 5, 2) - (5 + heard)) < 1e-9)
  }
  assert.ok(ticks >= 28829 && worst < 2, `${ticks} ticks, worst error ${worst} ms`)
})

test('the rest of the app asks output-time.js, not the browser', async () => {
  for (const name of await readdir(new URL('.', import.meta.url))) {
    if (!name.endsWith('.js') || name === 'output-time.js') continue
    const text = await readFile(new URL(name, import.meta.url), 'utf8')
    assert(!/\.outputLatency|\.getOutputTimestamp\(/.test(text), `${name} asks the browser itself`)
  }
})
