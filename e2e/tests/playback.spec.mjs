import { click, expect, test, visit } from './page.mjs'

test.beforeEach(async ({ page }) => {
  await visit(page)
  await click(page)
})

test('plays the samples of the plan exactly, on both sides, with position and meters', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    const [left, right] = [bl.noise(rate, 1), bl.noise(rate, 2)]
    bl.store.putSample(7, { rate, channels: [left, right] })
    bl.setPlan(bl.plan([bl.clip(7, 0.25, 1)]))
    await bl.loaded(7)
    await bl.listen()
    bl.audio.play(0)
    const during = await bl.until(() => bl.states.find(({ position }) => position > 0.5))
    await bl.until(() => bl.states.at(-1).position > 1.3)
    const heard = await bl.heard()
    const start = heard.left.findIndex((value) => value)
    return {
      left: bl.same(left, 0, heard.left, start),
      right: bl.same(right, 0, heard.right, start),
      after: bl.peak(heard.left.subarray(start + rate, start + rate + 1000)),
      rate,
      playing: during.playing,
      peaks: [...during.peaks],
      reports: bl.reports,
    }
  })
  expect(result.left).toBe(result.rate)
  expect(result.right).toBe(result.rate)
  expect(result.after).toBe(0)
  expect(result.playing).toBe(true)
  expect(result.peaks).toHaveLength(4)
  for (const peak of result.peaks) expect(peak).toBeCloseTo(0.5, 1)
  expect(result.reports).toEqual([])
})

test('stop falls silent, keeps the position and clears the meters', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    bl.store.putSample(1, { rate, channels: [bl.noise(rate * 3)] })
    bl.setPlan(bl.plan([bl.clip(1, 0, 3)]))
    await bl.loaded(1)
    await bl.listen()
    bl.audio.play(1)
    await bl.until(() => bl.states.at(-1)?.position > 1.2)
    bl.audio.stop()
    const stopped = await bl.until(() => bl.states.find(({ playing }, i) => !playing && i > 0))
    const last = await bl.until(() => {
      const state = bl.states.at(-1)
      return !state.playing && state.peaks.every((peak) => peak === 0) && state
    })
    // Stop is answered before its short fade is played.
    await new Promise((resolve) => setTimeout(resolve, 100))
    await bl.heard()
    bl.audio.seek(0.5)
    await bl.until(() => bl.states.at(-1).position === 0.5)
    return { stopped: stopped.position, last: last.position, silence: bl.peak((await bl.heard()).left), reports: bl.reports }
  })
  expect(result.stopped).toBeGreaterThan(1.2)
  expect(result.last).toBe(result.stopped)
  expect(result.silence).toBe(0)
  expect(result.reports).toEqual([])
})

test('a seek during playback continues at the new place', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    const source = bl.noise(rate * 4)
    bl.store.putSample(1, { rate, channels: [source] })
    bl.setPlan(bl.plan([bl.clip(1, 0, 4)]))
    await bl.loaded(1)
    bl.audio.play(0)
    await bl.until(() => bl.states.at(-1)?.position > 0.2)
    await bl.listen()
    bl.audio.seek(3)
    await bl.until(() => bl.states.at(-1).position > 3.2)
    const { left } = await bl.heard()
    const from = bl.locate(source, left, left.length - rate / 10)
    return { second: from / rate, exact: bl.same(source, from, left, left.length - rate / 10), wanted: rate / 10 }
  })
  expect(result.second).toBeGreaterThan(3.05)
  expect(result.second).toBeLessThan(3.5)
  expect(result.exact).toBe(result.wanted)
})

test('a loop repeats without a gap or an extra frame', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    const source = bl.noise(rate / 2)
    bl.store.putSample(1, { rate, channels: [source] })
    bl.setPlan(bl.plan([bl.clip(1, 1, 0.5)], { loop: [1, 1.5] }))
    await bl.loaded(1)
    await bl.listen()
    bl.audio.play(1)
    // Three times past the end of the loop.
    for (let pass = 0; pass < 3; pass++) {
      const before = bl.states.length
      await bl.until(() => bl.states.slice(before).some(({ position }, i, all) => i && position < all[i - 1].position))
    }
    const { left } = await bl.heard()
    const start = left.findIndex((value) => value)
    const passes = [0, 1, 2].map((pass) => bl.same(source, 0, left, start + pass * source.length))
    return { passes, frames: source.length, furthest: Math.max(...bl.states.map(({ position }) => position)) }
  })
  expect(result.passes).toEqual(Array(3).fill(result.frames))
  expect(result.furthest).toBeLessThan(1.5)
})

test('a sample added while playing is heard, and what already plays goes on', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    const first = bl.noise(rate * 5)
    bl.store.putSample(1, { rate, channels: [first] })
    bl.setPlan(bl.plan([bl.clip(1, 0, 5)], { tracks: 2 }))
    await bl.loaded(1)
    bl.audio.play(0)
    await bl.until(() => bl.states.at(-1)?.position > 0.2)
    const silent = Math.max(bl.states.at(-1).peaks[4], bl.states.at(-1).peaks[5])
    bl.store.putSample(2, { rate, channels: [bl.noise(rate * 5, 3)] })
    // Ahead of the playhead: a slow machine needs a while to load it, and then says so.
    bl.setPlan(bl.plan([bl.clip(1, 0, 5), bl.clip(2, 2, 3, { track: 1 })], { tracks: 2 }))
    await bl.until(() => bl.states.at(-1).peaks[4] > 0.4)
    return { silent, playing: bl.states.at(-1).playing, first: bl.states.at(-1).peaks[2], reports: bl.reports }
  })
  expect(result.silent).toBe(0)
  expect(result.playing).toBe(true)
  expect(result.first).toBeGreaterThan(0.4)
  expect(result.reports).toEqual([])
})
