// The whole app while devices go and return. What the browser would report is made up: no real device is unplugged here.
import { expect, test } from '@playwright/test'
import { panelsOnly } from './page.mjs'

// Some cases wait until the app gives up on an output.
test.setTimeout(45_000)

test.use({ permissions: ({ browserName }, use) => use(browserName === 'chromium' ? ['microphone', 'midi'] : []) })

/** Runs in the page before the app: keeps what the app opens, and stands in for the microphone, the keyboard and the time. */
function standIns() {
  const seen = (globalThis.seen = { contexts: [], reports: [], live: [], mics: [], gone: false, slept: 0 })
  const time = Date.now
  Date.now = () => time() + seen.slept
  globalThis.AudioContext = class extends AudioContext {
    constructor(...args) {
      super(...args)
      seen.contexts.push(this)
    }
  }
  globalThis.AudioWorkletNode = class extends AudioWorkletNode {
    constructor(...args) {
      super(...args)
      if (args[1] !== 'bloodline-engine') return
      const post = this.port.postMessage.bind(this.port)
      this.port.postMessage = (message, ...more) => {
        if (message.type === 'live') seen.live.push(message)
        post(message, ...more)
      }
      this.port.addEventListener('message', ({ data }) => data.position !== undefined && data.peaks && seen.reports.push(data))
    }
  }
  const { mediaDevices } = navigator
  mediaDevices.enumerateDevices = async () => [
    { kind: 'audiooutput', deviceId: 's', label: 'Speakers' },
    ...(seen.gone ? [] : [{ kind: 'audioinput', deviceId: 'm', label: 'Microphone' }]),
  ]
  mediaDevices.getUserMedia = async () => {
    const context = new OfflineAudioContext(1, 1, 48000) && seen.contexts.at(-1)
    const tone = new OscillatorNode(context)
    const out = new MediaStreamAudioDestinationNode(context, { channelCount: 1 })
    tone.connect(out)
    tone.start()
    seen.mics.push(out.stream.getAudioTracks()[0])
    return out.stream
  }
  seen.unplug = () => {
    seen.gone = true
    const track = seen.mics.at(-1)
    track.stop()
    track.dispatchEvent(new Event('ended'))
    mediaDevices.dispatchEvent(new Event('devicechange'))
  }
  seen.plugIn = () => {
    seen.gone = false
    mediaDevices.dispatchEvent(new Event('devicechange'))
  }
  // The clock of the output stands still while the browser goes on saying that it runs.
  seen.freeze = () => {
    const context = seen.contexts.at(-1)
    const { currentTime } = context
    Object.defineProperty(context, 'currentTime', { configurable: true, get: () => currentTime })
  }
  seen.thaw = () => delete seen.contexts.at(-1).currentTime
}

const notice = (page) => page.locator('#error')
const control = (page, name) => page.getByRole('button', { name, exact: true }).first()
const press = (page, name) => control(page, name).click({ force: true })
const last = (page) => page.evaluate(() => seen.reports.at(-1) ?? { position: 0, playing: false })
const moves = async (page) => {
  const { position } = await last(page)
  await expect.poll(async () => { const now = await last(page); return now.playing && now.position !== position }).toBe(true)
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => { throw error })
  await page.addInitScript(standIns)
  await page.addInitScript(panelsOnly)
  await page.goto('/')
  await control(page, 'Play (Space)').waitFor({ state: 'attached' })
})

async function play(page) {
  await press(page, 'Play (Space)')
  await expect.poll(async () => (await last(page)).position).toBeGreaterThan(0.5)
}

/** A take on a new audio track that has run for a second and a half. */
async function record(page) {
  await press(page, 'Add audio track')
  await press(page, 'Record')
  // The panel of the recording moves the track buttons.
  await control(page, 'Start recording').waitFor({ state: 'attached' })
  await page.getByRole('button', { name: /^Arm .* for recording$/ }).first().click({ force: true })
  await expect.poll(() => page.evaluate(() => seen.mics.length)).toBe(1)
  await page.waitForTimeout(300)
  await press(page, 'Start recording')
  await expect.poll(async () => (await last(page)).position, { timeout: 15_000 }).toBeGreaterThan(1.5)
}

/** The recording is in the project. */
async function kept(page) {
  await expect(control(page, 'Record')).toBeAttached()
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('button')].some((e) => /Recording \d/.test(e.ariaLabel ?? e.textContent)))).toBe(true)
}

for (const [name, act, says, goesOn] of [
  ['the system closes the output', () => seen.contexts.at(-1).close(), 'opened it again', false],
  ['the output stands still for two seconds', async () => {
    seen.freeze()
    await new Promise((done) => setTimeout(done, 2000))
    seen.thaw()
  }, '', true],
  ['the output stands still for good', () => seen.freeze(), 'opened it again', false],
  ['the computer sleeps for an hour', () => {
    seen.slept += 3_600_000
  }, 'slept', false],
]) {
  test(`${name}: stopped`, async ({ page }) => {
    await play(page)
    await press(page, 'Stop and return to the start marker')
    await page.evaluate(act)
    await page.waitForTimeout(1000)
    await play(page)
    await moves(page)
  })

  test(`${name}: playing`, async ({ page }) => {
    await play(page)
    const before = await last(page)
    await page.evaluate(act)
    if (says) await expect(notice(page)).toContainText(says, { timeout: 12_000 })
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    if (!goesOn) {
      await expect(control(page, 'Play (Space)')).toBeAttached()
      await expect.poll(async () => (await last(page)).playing).toBe(false)
      const after = await last(page)
      expect(Math.abs(after.position - before.position)).toBeLessThan(10)
      await press(page, 'Play (Space)')
    }
    await moves(page)
    if (goesOn) await expect(notice(page)).toBeHidden()
  })

  test(`${name}: recording`, async ({ page }) => {
    await record(page)
    await page.evaluate(act)
    if (goesOn) {
      await moves(page)
      await press(page, 'Stop recording')
    } else await expect(notice(page)).toContainText('kept', { timeout: 12_000 })
    await kept(page)
    await press(page, 'Play (Space)')
    await moves(page)
  })
}

test('the microphone goes during a recording and opens again when it returns', async ({ page }) => {
  await record(page)
  await page.evaluate(() => seen.unplug())
  await expect(notice(page)).toContainText('unplugged')
  await kept(page)
  await page.evaluate(() => seen.plugIn())
  await expect.poll(() => page.evaluate(() => seen.mics.length)).toBe(2)
  // Why the recording is shorter stays to be read.
  await expect(notice(page)).toContainText('unplugged')
  await press(page, 'Start recording')
  await expect(control(page, 'Stop recording')).toBeAttached()
})

test('no key hangs when the output goes or the computer sleeps while playing live', async ({ page }) => {
  await press(page, 'Add instrument track')
  await page.waitForTimeout(500)
  await press(page, 'Keyboard: play an instrument')
  await page.keyboard.down('KeyA')
  await expect.poll(() => page.evaluate(() => seen.live.length)).toBe(1)
  await page.evaluate(() => (seen.slept += 3_600_000))
  await expect.poll(() => page.evaluate(() => seen.live.at(-1).on)).toBe(false)
  await page.keyboard.up('KeyA')
  await page.evaluate(() => seen.contexts.at(-1).close())
  await expect.poll(() => page.evaluate(() => seen.contexts.length)).toBe(2)
  await page.keyboard.down('KeyS')
  await page.keyboard.up('KeyS')
  await expect.poll(() => page.evaluate(() => seen.live.slice(-2).map(({ on }) => on))).toEqual([true, false])
})

test('a page without a click asks for one, and then the song plays', async ({ page }) => {
  // A click made by the page itself is none for the browser.
  const asked = page.waitForEvent('console', (message) => message.text().startsWith('said '))
  await page.addInitScript(() => addEventListener('load', async () => {
    const wait = () => new Promise((done) => setTimeout(done, 100))
    const find = () => document.querySelector('button[aria-label="Play (Space)"]')
    while (!find()) await wait()
    find().click()
    const notice = document.querySelector('#error')
    while (!notice.textContent) await wait()
    console.log('said ' + notice.textContent)
  }))
  await page.reload()
  expect((await asked).text()).toContain('Click the page.')
  await page.mouse.click(700, 300)
  await expect(notice(page)).toBeHidden()
  await moves(page)
})
