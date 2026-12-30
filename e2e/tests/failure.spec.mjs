import { click, expect, test, visit } from './page.mjs'

test.beforeEach(async ({ page }) => {
  await visit(page)
  await click(page)
})

test('after a trap the user is told, and playing again brings the sound back', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    const source = bl.noise(rate * 3)
    bl.store.putSample(1, { rate, channels: [source] })
    bl.audio.setPlan(bl.plan([bl.clip(1, 0, 3)]))
    await bl.loaded(1)
    await bl.context().audioWorklet.addModule('./trap.js')
    bl.audio.play(0)
    await bl.until(() => bl.states.at(-1)?.position > 0.2)
    new AudioWorkletNode(bl.context(), 'trap', { numberOfInputs: 0 }).connect(bl.context().destination)
    await bl.until(() => bl.reports.length)
    const after = { reports: [...bl.reports], playing: bl.states.at(-1).playing, sound: bl.audio.running() }

    const engines = bl.engines()
    bl.audio.play(1)
    await bl.until(() => bl.engines() > engines)
    await bl.loaded(1)
    await bl.listen()
    const from = bl.states.length
    await bl.until(() => bl.states.slice(from).at(-1)?.position > 1.6)
    const { left } = await bl.heard()
    const at = left.length - rate / 10
    const source_at = bl.locate(source, left, at)
    return { ...after, recovered: bl.audio.running(), at: source_at / rate, exact: bl.same(source, source_at, left, at), wanted: rate / 10, all: bl.reports }
  })
  expect(result.reports).toEqual([expect.stringMatching(/^Audio has stopped: .+ Press play to start it again\.$/)])
  expect(result.playing).toBe(false)
  expect(result.sound).toBe(false)
  expect(result.recovered).toBe(true)
  expect(result.at).toBeGreaterThan(1.3)
  expect(result.exact).toBe(result.wanted)
  expect(result.all).toHaveLength(1)
})

test('a refused plan is reported, the old one plays on, and the next good one is heard', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    const [first, second] = [bl.noise(rate * 9, 1), bl.noise(rate * 9, 2)]
    bl.store.putSample(1, { rate, channels: [first] })
    bl.store.putSample(2, { rate, channels: [second] })
    bl.audio.setPlan(bl.plan([bl.clip(1, 0, 9)]))
    await bl.loaded(1)
    bl.audio.play(0)
    await bl.until(() => bl.states.at(-1)?.position > 0.1)
    bl.audio.setPlan(bl.plan([bl.clip(2, -1, 9)]))
    await bl.until(() => bl.reports.length)
    const last = async (source) => {
      await bl.listen()
      const from = bl.states.length
      await bl.until(() => bl.states.length > from + 6)
      const { left } = await bl.heard()
      return bl.locate(source, left, left.length - 256) > 0
    }
    const old = await last(first)
    bl.audio.setPlan(bl.plan([bl.clip(2, 0, 9)]))
    await bl.loaded(2)
    return { old, next: await last(second), playing: bl.states.at(-1).playing, reports: bl.reports }
  })
  expect(result.reports).toEqual([expect.stringMatching(/refused the arrangement \(code 6\)/)])
  expect(result.old).toBe(true)
  expect(result.next).toBe(true)
  expect(result.playing).toBe(true)
})

test('a missing sample is reported and the rest plays', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    bl.store.putSample(2, { rate, channels: [bl.noise(rate)] })
    bl.audio.setPlan(bl.plan([bl.clip(1, 0, 1), bl.clip(2, 0, 1)]))
    await bl.loaded(2)
    bl.audio.play(0)
    await bl.until(() => bl.states.at(-1)?.peaks[0] > 0.4)
    return bl.reports
  })
  expect(result).toEqual([expect.stringMatching(/missing from storage/)])
})

test('an engine that cannot be loaded is reported, and the next click tries again', async ({ page, context }) => {
  const other = await context.newPage()
  await other.route('**/engine.wasm', (route) => route.fulfill({ status: 503 }), { times: 1 })
  await visit(other)
  await other.getByRole('button').click()
  await other.evaluate(() => bl.until(() => bl.reports.length))
  expect(await other.evaluate(() => bl.reports)).toEqual(
    expect.arrayContaining([expect.stringMatching(/could not be loaded \(HTTP 503\)/)]),
  )
  await click(other)
})
