// The whole app recording its own mix, beside an input that hears the same through the browser's own nodes.
import { expect, test } from '@playwright/test'
import { RATE, wav } from './page.mjs'

test.setTimeout(60_000)
test.use({ permissions: ({ browserName }, use) => use(browserName === 'chromium' ? ['microphone'] : []) })

// How many frames later the input hears what the engine plays.
const LATE = 1024

/** Runs in the page before the app: an input that hears the engine, and what the engine is given. */
function standIns(late) {
  const seen = (globalThis.seen = { samples: new Map(), opened: 0 })
  const delayOf = (context) => {
    if (seen.delay) return seen.delay
    const delay = (seen.delay = new DelayNode(context, { delayTime: late / context.sampleRate, channelCount: 2 }))
    const connect = delay.connect.bind(delay)
    // Not to where "Hear yourself" plays it: that is the engine again, and browsers make such a circle a block longer.
    delay.connect = (target, ...more) => (target instanceof GainNode ? target : connect(target, ...more))
    return delay
  }
  globalThis.AudioContext = class extends AudioContext {
    createMediaStreamSource = () => delayOf(this)
  }
  globalThis.AudioWorkletNode = class extends AudioWorkletNode {
    constructor(...args) {
      super(...args)
      if (args[1] !== 'bloodline-engine') return
      this.connect(delayOf(args[0]))
      localStorage.setItem('bloodline.input', JSON.stringify({ id: '', delays: { Loop: late / args[0].sampleRate } }))
      const post = this.port.postMessage.bind(this.port)
      this.port.postMessage = (message, ...more) => {
        const { type, id, at, parts, frames, channels } = message
        if (type === 'begin') seen.samples.set(id, Array.from({ length: channels }, () => new Float32Array(frames)))
        if (type === 'write') parts.forEach((part, i) => seen.samples.get(id)[i].set(part, at))
        post(message, ...more)
      }
    }
  }
  const { mediaDevices } = navigator
  mediaDevices.enumerateDevices = async () => [{ kind: 'audioinput', deviceId: 'i', label: 'Loop' }]
  mediaDevices.getUserMedia = async () => {
    seen.opened++
    const out = new MediaStreamAudioDestinationNode(new AudioContext())
    const [track] = out.stream.getAudioTracks()
    Object.defineProperty(track, 'label', { value: 'Loop' })
    track.getSettings = () => ({ channelCount: 2 })
    return out.stream
  }
}

const control = (page, name) => page.getByRole('button', { name, exact: true }).first()
const press = (page, name) => control(page, name).click({ force: true })
const shot = (page, name) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}/${name}.png` })

test('Main and an input that hears it are the same to the frame, in one take', async ({ page }) => {
  page.on('pageerror', (error) => { throw error })
  await page.addInitScript(standIns, LATE)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await control(page, 'Play (Space)').waitFor({ state: 'attached' })
  // A tune that never repeats on the left, and noise on the right.
  const tune = wav(8, 2, (i, side) => (side ? ((i * 7919) % 40009) / 80018 - 0.25 : 0.3 * Math.sin((i / RATE) ** 2 * 900)))
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press(page, 'Import audio')])
  await chooser.setFiles({ name: 'Tune.wav', mimeType: 'audio/wav', buffer: tune })
  await expect.poll(() => page.evaluate(() => seen.samples.size)).toBe(1)
  await press(page, 'Record')
  // The panel of the recording moves the track buttons.
  await control(page, 'Start recording').waitFor({ state: 'attached' })
  for (let i = 0; i < 2; i++) {
    await press(page, 'Audio track')
    await control(page, `Arm Track ${2 + i} for recording`).click({ force: true, modifiers: ['Control'] })
  }
  const inputs = page.getByRole('button', { name: /^Input of Track/ })
  await expect(inputs).toHaveCount(2)
  await expect.poll(() => page.evaluate(() => seen.opened)).toBe(1)
  // Until the input is open the panel still changes.
  await expect(control(page, 'Measure delay')).toBeAttached()
  await inputs.first().click({ force: true })
  await shot(page, 'menu')
  await press(page, 'Main')
  await press(page, 'Off')
  await page.waitForTimeout(300)
  await press(page, 'Start recording')
  await page.waitForTimeout(3000)
  await shot(page, 'recording')
  await press(page, 'Stop recording')
  await expect.poll(() => page.evaluate(() => seen.samples.size), { timeout: 20_000 }).toBe(3)
  await page.waitForTimeout(1000)
  const found = await page.evaluate((late) => {
    // The second track records the right side of the device.
    const [[, a], [b]] = [...seen.samples.values()].slice(-2)
    let [furthest, loudest] = [0, 0]
    for (let i = 2 * late; i < a.length; i++) {
      furthest = Math.max(furthest, Math.abs(a[i] - b[i]))
      loudest = Math.max(loudest, Math.abs(a[i]))
    }
    return { furthest, loudest, frames: [a.length, b.length] }
  }, LATE)
  expect(found.loudest).toBeGreaterThan(0.05)
  expect(found.furthest).toBeLessThan(1e-6)
  expect(found.frames[0]).toBe(found.frames[1])
  await shot(page, 'recorded')
  // The last track that needs the input lets go of it, and a take can wait for the first sound.
  await inputs.last().click({ force: true })
  await press(page, 'Main')
  await press(page, 'Start with the first sound')
  await expect(page.getByRole('button', { name: 'Hear yourself' })).toHaveCount(0)
  await shot(page, 'first-sound')
})
