import { expect, test, visit } from './page.mjs'

// The error lies at least this many dB below the sound at 192 kbit/s. Measured in Chromium: 79, 5.2 and 25.3. The noise fills everything up to 20 kHz, so little can be hidden
// in it, and an encoder does well to spend its bits where they are heard.
const LEAST = { tone: 60, noise: 4.5, drums: 22 }

test('the browser finds a tone, noise and drums in their place in MP3 files of every rate', async ({ page }) => {
  test.slow()
  await visit(page)
  const results = await page.evaluate(async () => {
    const { encode } = await import('./encode.js')
    const results = []
    for (const rate of [44100, 48000]) {
      const n = 2 * rate + 321
      const hiss = [bl.noise(n, 1), bl.noise(n, 2)]
      const soft = (value, i) => value * Math.min(1, i / 1000, (n - 1 - i) / 1000)
      const sounds = {
        tone: [bl.sine(n, rate, 997).map(soft), bl.sine(n, rate, 1503).map(soft)],
        noise: hiss.map((side) => side.map((value, i) => soft(0.5 * value, i))),
        // A drum on every half second and a cymbal between, which begin at once.
        drums: hiss.map((side) => side.map((value, i) => {
          const [drum, cymbal] = [(i / rate) % 0.5, (i / rate + 0.25) % 0.5]
          return 0.6 * Math.sin(2 * Math.PI * 55 * drum) * Math.exp(-9 * drum) + 0.25 * value * Math.exp(-25 * cymbal)
        })),
      }
      for (const [name, sides] of Object.entries(sounds)) {
        for (const bitrate of [128000, 192000, 256000, 320000]) {
          const file = await encode({ blocks: [sides], frames: n, peak: 1 }, rate, { format: 'mp3', bitrate })
          const got = await new OfflineAudioContext(2, n, rate).decodeAudioData(await file.arrayBuffer())
          // Some browsers keep the silence that an encoder and a decoder add, which every player knows: 1105 frames.
          const late = got.length === n ? 0 : 1105
          const below = sides.map((side, k) => {
            const data = got.getChannelData(k)
            let [all, off] = [0, 0]
            side.forEach((value, i) => {
              all += value ** 2
              off += (value - data[i + late]) ** 2
            })
            return 10 * Math.log10(all / off)
          })
          results.push({ name, rate, kbps: bitrate / 1000, extra: got.length - n, below: Math.min(...below) })
        }
      }
    }
    return results
  })
  for (const { name, rate, kbps, extra, below } of results) {
    const label = `${name}, ${rate} Hz, ${kbps} kbit/s`
    expect(extra, label).toBeGreaterThanOrEqual(0)
    if (kbps === 192) expect(below, label).toBeGreaterThan(LEAST[name])
    // In another place nothing would match at all.
    expect(below, label).toBeGreaterThan(2)
  }
  test.info().annotations.push({ type: 'measured', description: JSON.stringify(results) })
})
