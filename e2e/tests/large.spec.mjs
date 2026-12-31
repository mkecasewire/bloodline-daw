import { click, expect, test, visit } from './page.mjs'

const SECONDS = 600

test('importing ten minutes of stereo while playing leaves no gap, and it is saved', { tag: '@alone' }, async ({ page, browserName }) => {
  test.setTimeout(90_000)
  await visit(page)
  await click(page)
  const result = await page.evaluate(async (seconds) => {
    const rate = bl.audio.sampleRate()
    const clips = [bl.clip(1, 0, 20)]
    const options = { loop: [0, 20], tracks: 2 }
    const source = bl.noise(rate * 20)
    await bl.store.putSample(1, { rate, channels: [source] })
    bl.setPlan(bl.plan(clips, options))
    await bl.loaded(1)
    const file = new File([bl.wav([bl.sine(rate * seconds, rate), bl.sine(rate * seconds, rate, 660)], rate, 16)], 'long.wav')

    bl.audio.play(0)
    await bl.until(() => bl.states.at(-1)?.position > 0.5)
    await bl.listen()
    await bl.until(() => bl.states.at(-1).position > 2)
    const usual = (await bl.heard()).stall
    // Making the long file held up the page before there was anything to hear.
    const underruns = () => bl.context().playbackStats?.underrunEvents
    const before = underruns()
    // Which step each one is noticed in, and after how many milliseconds. Chromium counts anew about once a second, so it
    // may have been in the step before.
    const late = []
    let doing = 'decode'
    const start = performance.now()
    let count = before
    const look = setInterval(() => {
      if (underruns() === count) return
      late.push(`${underruns() - count} in ${doing}, after ${Math.round(performance.now() - start)} ms, ${before} before`)
      count = underruns()
    }, 20)

    // The steps of `importFiles` in web/main.js.
    const sample = await bl.audio.decode(file)
    doing = 'load'
    const saving = bl.store.putSample(2, sample)
    bl.setPlan(bl.plan([...clips, bl.clip(2, 30, seconds, { track: 1 })], options))
    await bl.loaded(2)
    doing = 'save'
    await saving
    doing = 'compare'
    const { left, stall } = await bl.heard()
    // The first track must be there in every frame; it jumps back to its start at the end of the loop. The crossfade
    // from plan to plan may round the last digit.
    let wrong = 0
    let at = bl.locate(source, left, 0)
    for (const value of left) {
      if (Math.abs(value - source[at]) > 1e-6) wrong++
      at = (at + 1) % source.length
    }
    await new Promise((resolve) => setTimeout(resolve, 1200))
    clearInterval(look)
    await bl.store.saveProject(bl.project('long', [1, 2]))
    return { usual, stall, wrong, frames: left.length, underruns: late, reports: bl.reports }
  }, SECONDS)
  test.info().annotations.push({ type: 'longest hold-up of the audio thread', description: `${result.stall} ms, usually ${result.usual} ms` })
  expect(result.reports).toEqual([])
  expect(result.wrong).toBe(0)
  // Browsers keep a few blocks ready; Firefox and Chromium ask for up to about 20 ms at a time even when idle.
  expect(result.stall).toBeLessThan(result.usual + 40)
  if (browserName === 'chromium') expect(result.underruns).toEqual([])

  await page.reload()
  await page.waitForFunction(() => globalThis.bl)
  const back = await page.evaluate(async (seconds) => {
    const { rate, channels } = await bl.store.sample(2)
    const step = 2 ** -14
    const wrong = [440, 660].map((hz, k) => {
      let worst = 0
      for (let i = 0; i < channels[k].length; i++) {
        worst = Math.max(worst, Math.abs(channels[k][i] - 0.5 * Math.sin((2 * Math.PI * hz * i) / rate)))
      }
      return worst < step
    })
    return { seconds: channels.map((data) => data.length / rate), right: wrong, disk: await bl.onDisk() }
  }, SECONDS)
  expect(back).toEqual({ seconds: [SECONDS, SECONDS], right: [true, true], disk: { name: 'long', ids: [1, 2], lost: [] } })
})
