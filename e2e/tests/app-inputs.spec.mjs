// The whole app with an interface of eight inputs, recorded at once. The inputs are made up: no real device was tried.
import { expect, test } from '@playwright/test'

test.setTimeout(60_000)
test.use({ permissions: ({ browserName }, use) => use(browserName === 'chromium' ? ['microphone'] : []) })

// Every input plays the same noise, each this many frames ahead of the one before it.
const APART = 100

/** Runs in the page before the app: the interface, and what the engine is given. */
function standIns([inputs, apart]) {
  const seen = (globalThis.seen = { contexts: [], samples: new Map(), opened: 0 })
  globalThis.AudioContext = class extends AudioContext {
    constructor(...args) {
      super(...args)
      seen.contexts.push(this)
    }
    // Chromium mixes a stream down to two channels here, so the interface goes past it.
    createMediaStreamSource = () => seen.source
  }
  globalThis.AudioWorkletNode = class extends AudioWorkletNode {
    constructor(...args) {
      super(...args)
      if (args[1] !== 'bloodline-engine') return
      const post = this.port.postMessage.bind(this.port)
      this.port.postMessage = (message, ...more) => {
        const { type, id, at, parts, frames, channels } = message
        if (type === 'begin') seen.samples.set(id, Array.from({ length: channels }, () => new Float32Array(frames)))
        if (type === 'write') parts.forEach((part, i) => seen.samples.get(id)[i].set(part, at))
        post(message, ...more)
      }
      this.port.addEventListener('message', ({ data }) => data.peaks && (seen.report = data))
    }
  }
  const { mediaDevices } = navigator
  mediaDevices.enumerateDevices = async () => [{ kind: 'audioinput', deviceId: 'i', label: 'Interface' }]
  mediaDevices.getUserMedia = async () => {
    seen.opened++
    const context = seen.contexts.at(-1)
    const buffer = new AudioBuffer({ length: 40009, numberOfChannels: inputs, sampleRate: context.sampleRate })
    seen.noise = Float32Array.from({ length: buffer.length }, (_, i) => ((i * 7919) % 40009) / 80000 + 0.01)
    for (let c = 0; c < inputs; c++) buffer.copyToChannel(seen.noise.map((_, i) => seen.noise[(i + apart * c) % buffer.length]), c)
    const source = new AudioBufferSourceNode(context, { buffer, loop: true })
    const out = new MediaStreamAudioDestinationNode(context)
    seen.source = source
    source.start()
    const [track] = out.stream.getAudioTracks()
    track.getSettings = () => ({ channelCount: inputs })
    return out.stream
  }
}

const control = (page, name) => page.getByRole('button', { name, exact: true }).first()
const press = (page, name) => control(page, name).click({ force: true })

/** Opens the app and arms `count` new tracks. */
async function open(page, inputs, count) {
  page.on('pageerror', (error) => { throw error })
  await page.addInitScript(standIns, [inputs, APART])
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await control(page, 'Play (Space)').waitFor({ state: 'attached' })
  await press(page, 'Record')
  // The panel of the recording moves the track buttons.
  await control(page, 'Start recording').waitFor({ state: 'attached' })
  for (let i = 0; i < count; i++) {
    await press(page, i ? 'Audio track' : 'Add audio track')
    await control(page, `Arm Track ${i + 1}`).click({ force: true, modifiers: ['Control'] })
  }
  await expect.poll(() => page.evaluate(() => seen.opened)).toBe(1)
  await page.waitForTimeout(500)
}

test('eight inputs become eight clips that begin at the same frame, without a count-in', async ({ page }) => {
  await open(page, 8, 8)
  await press(page, 'Off')
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/inputs.png` })
  await press(page, 'Hear yourself')
  await press(page, 'Start recording')
  await page.waitForTimeout(2500)
  // Each is heard on its own track.
  const peaks = await page.evaluate(() => [...seen.report.peaks])
  for (let i = 0; i < 8; i++) expect(peaks[2 + 2 * i]).toBeGreaterThan(0.1)
  await press(page, 'Stop recording')
  await expect.poll(() => page.evaluate(() => seen.samples.size), { timeout: 20_000 }).toBe(8)
  await page.waitForTimeout(1000)
  const found = await page.evaluate((apart) => {
    const { noise } = seen
    const all = [...seen.samples.values()].map(([data]) => data)
    const near = (a, b) => Math.abs(a - b) < 5e-6
    const from = noise.findIndex((_, k) => [1000, 1001, 1002, 1003, 5000, 9000].every((i) => near(all[0][i], noise[(k + i) % noise.length])))
    const wrong = all.map((data, c) => {
      let count = 0
      for (let i = 1000; i < data.length - 1000; i++) if (!near(data[i], noise[(from + i + apart * c) % noise.length])) count++
      return count
    })
    return { from, wrong, frames: all.map((data) => data.length) }
  }, APART)
  expect(found.from).toBeGreaterThanOrEqual(0)
  expect(found.wrong).toEqual(Array(8).fill(0))
  expect(new Set(found.frames).size).toBe(1)
  expect(found.frames[0]).toBeGreaterThan(48000)
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/recorded.png` })
  await expect(page.getByText(/Could not/)).toHaveCount(0)
  // One step back takes all of them.
  await page.keyboard.press('Control+z')
  await expect(control(page, 'Start recording')).toBeAttached()
})

test('a browser that offers two inputs says so when a third track is armed', async ({ page }) => {
  await open(page, 2, 3)
  await press(page, 'Are inputs missing?')
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/few.png` })
  expect(await page.evaluate(() => seen.opened)).toBe(1)
})

test('a loop of the Looper plays on when the waiting for sound ends', async ({ page }) => {
  await open(page, 1, 1)
  await press(page, 'Hear yourself')
  await press(page, 'Effects of Track 1')
  await press(page, '+ Add')
  await page.keyboard.type('Looper')
  await page.keyboard.press('Enter')
  // The transport has a button of the same name.
  const pedal = (name) => page.getByRole('button', { name, exact: true }).last().click({ force: true })
  const doing = () => page.evaluate(() => seen.report.loops?.[1])
  await expect.poll(doing).toBe(0)
  await pedal('Record')
  await expect.poll(doing).toBe(1)
  await page.waitForTimeout(700)
  await pedal('Play')
  await expect.poll(doing).toBe(2)
  await page.keyboard.press('Control+k')
  await page.keyboard.type('Wait for sound')
  await page.keyboard.press('Enter')
  await press(page, 'Start waiting')
  await page.waitForTimeout(1500)
  await press(page, 'Stop')
  await expect(control(page, 'Start waiting')).toBeAttached()
  await page.waitForTimeout(300)
  expect(await doing()).toBe(2)
})
