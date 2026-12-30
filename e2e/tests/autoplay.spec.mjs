import { click, expect, test, visit } from './page.mjs'

/** What the page itself saw. Asking with `evaluate` would count as a click in Chromium. */
const logged = (page, text) => page.waitForEvent('console', (message) => message.text().startsWith(text))

test('there is no sound before a click, and then playback starts from its beginning', async ({ page }) => {
  const idle = logged(page, 'idle')
  await page.goto('/test.html?play')
  expect((await idle).text()).toMatch(/^idle (suspended|interrupted), sound off, at 0 and 0 seconds$/)
  await click(page)
  const result = await page.evaluate(async () => {
    const first = await bl.until(() => bl.states.find(({ peaks }) => peaks[0] > 0.4))
    return { early: first.position < 0.2, playing: first.playing, reports: bl.reports }
  })
  expect(result).toEqual({ early: true, playing: true, reports: [] })
})

test('a key press starts the sound too', async ({ page }) => {
  await visit(page)
  await page.keyboard.press('Space')
  await page.evaluate(() => bl.running())
})

test('playback goes on where it was after the browser suspends the sound', async ({ page }) => {
  await visit(page)
  await click(page)
  const result = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    const source = bl.noise(rate * 9)
    bl.store.putSample(1, { rate, channels: [source] })
    bl.audio.setPlan(bl.plan([bl.clip(1, 0, 9)]))
    await bl.loaded(1)
    await bl.listen()
    bl.audio.play(0)
    await bl.until(() => bl.states.at(-1)?.position > 0.3)
    const seen = []
    bl.context().addEventListener('statechange', () => seen.push(bl.context().state))
    await bl.context().suspend()
    await bl.running()
    const before = bl.states.at(-1).position
    await bl.until(() => bl.states.at(-1).position > before + 0.3)
    const { left } = await bl.heard()
    const start = left.findIndex((value) => value)
    return { seen, exact: bl.same(source, 0, left, start), heard: left.length - start }
  })
  expect(result.seen).toEqual(['suspended', 'running'])
  expect(result.exact).toBe(result.heard)
})

test('after an interruption that refuses to resume, the next click brings the sound back (simulated)', async ({ page }) => {
  await visit(page)
  await click(page)
  const refused = await page.evaluate(async () => {
    const context = bl.context()
    const { resume } = context
    let tries = 0
    // What a phone call does: the state is 'interrupted' and resuming fails until it is over.
    Object.defineProperty(context, 'state', { value: 'interrupted', configurable: true })
    context.resume = () => (tries++, Promise.reject(new DOMException('interrupted', 'InvalidStateError')))
    await resume.call(context)
    await context.suspend()
    globalThis.over = () => {
      delete context.state
      delete context.resume
    }
    await bl.until(() => tries)
    return { tries, sound: bl.audio.running(), reports: bl.reports }
  })
  expect(refused.tries).toBeGreaterThan(0)
  expect(refused.sound).toBe(false)
  expect(refused.reports).toEqual([])
  await page.evaluate(() => over())
  await click(page)
})

test('a project made at one sample rate sounds the same at another on the next visit', async ({ page }) => {
  await visit(page, '?rate=44100')
  await click(page)
  await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    await bl.store.putSample(1, { rate, channels: [bl.sine(rate * 2, rate, 440), bl.sine(rate * 2, rate, 660, 0.25)] })
    await bl.store.saveProject(bl.project('tone', [1]))
  })
  await visit(page, '?rate=48000')
  await click(page)
  const result = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    bl.audio.setPlan(bl.plan([bl.clip(1, 0, 2)]))
    await bl.loaded(1)
    await bl.listen()
    bl.audio.play(0)
    await bl.until(() => bl.states.at(-1)?.position > 2.2)
    const { left, right } = await bl.heard()
    const start = left.findIndex((value) => value)
    const end = left.findLastIndex((value) => value)
    return {
      rate,
      seconds: (end - start) / rate,
      pitches: [left, right].map((data) => bl.pitch(data.subarray(start, end), rate)),
      peaks: [left, right].map(bl.peak),
    }
  })
  expect(result.rate).toBe(48000)
  expect(result.seconds).toBeCloseTo(2, 2)
  expect(result.pitches[0]).toBeCloseTo(440, 1)
  expect(result.pitches[1]).toBeCloseTo(660, 1)
  expect(result.peaks[0]).toBeCloseTo(0.5, 2)
  expect(result.peaks[1]).toBeCloseTo(0.25, 2)
})
