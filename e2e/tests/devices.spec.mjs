import { click, expect, test, visit } from './page.mjs'

/** Plays a tone of nine seconds and waits until it is heard. */
async function playing(page) {
  await visit(page)
  await click(page)
  await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    bl.store.putSample(1, { rate, channels: [bl.sine(rate * 9, rate)] })
    bl.setPlan(bl.plan([bl.clip(1, 0, 9)]))
    await bl.loaded(1)
    bl.audio.play(0)
    await bl.until(() => bl.states.at(-1)?.position > 0.5 && bl.states.at(-1).peaks[0] > 0.4)
  })
}

test('an output that the system closes is replaced, and one press plays the same song again', async ({ page }) => {
  await playing(page)
  const result = await page.evaluate(async () => {
    const before = bl.states.at(-1).position
    await bl.context().close()
    await bl.until(() => bl.audio.context() !== bl.context() && bl.audio.running() && bl.engines() === 2)
    const stopped = await bl.until(() => !bl.states.at(-1).playing && bl.states.at(-1))
    const from = bl.states.length
    bl.audio.play(stopped.position)
    const heard = await bl.until(() => bl.states.slice(from).find(({ peaks, playing }) => playing && peaks[0] > 0.4))
    return { off: Math.abs(stopped.position - before), on: heard.position >= stopped.position, reports: bl.reports }
  })
  expect(result.off).toBeLessThan(0.3)
  expect(result.on).toBe(true)
  expect(result.reports).toEqual([])
})

test('the song sounds right on a new output with another sample rate', async ({ page }) => {
  await playing(page)
  const result = await page.evaluate(async () => {
    history.replaceState(null, '', '?rate=32000')
    bl.audio.renew()
    await bl.until(() => bl.audio.running() && bl.engines() === 2)
    await bl.loaded(1)
    const context = bl.audio.context()
    const analyser = new AnalyserNode(context, { fftSize: 32768 })
    bl.node().connect(analyser)
    bl.audio.play(0)
    await bl.until(() => bl.states.at(-1).position > 1.5)
    const data = new Float32Array(16000)
    analyser.getFloatTimeDomainData(data)
    return { rate: context.sampleRate, pitch: bl.pitch(data, context.sampleRate), reports: bl.reports }
  })
  expect(result.rate).toBe(32000)
  expect(result.pitch).toBeCloseTo(440, 0)
  expect(result.reports).toEqual([])
})

test('an output that goes while it is being opened leaves one engine that plays', async ({ page }) => {
  await visit(page)
  await page.evaluate(() => {
    bl.audio.gesture()
    bl.audio.renew()
  })
  await click(page)
  const result = await page.evaluate(async () => {
    await bl.until(() => bl.audio.running() && bl.engines())
    return { engines: bl.engines(), reports: bl.reports }
  })
  expect(result).toEqual({ engines: 1, reports: [] })
})
