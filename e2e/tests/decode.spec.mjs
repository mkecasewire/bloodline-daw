import { expect, test, visit } from './page.mjs'

test.beforeEach(async ({ page }) => visit(page))

test('mono and stereo WAV files come in exactly, with either header', async ({ page }) => {
  const errors = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    const errors = {}
    for (const bits of [16, 24, 32]) {
      for (const count of [1, 2]) {
        for (const extensible of [false, true]) {
          const channels = Array.from({ length: count }, (_, k) => bl.noise(5000, k + 1))
          const bytes = bl.wav(channels, rate, bits, { extensible })
          const got = await bl.audio.decode(new File([bytes], 'a.wav'))
          const label = `${bits} bits, ${count} channels, ${extensible ? 'long' : 'short'} header`
          if (got.rate !== rate || got.channels.length !== count || got.channels[0].length !== 5000) errors[label] = got
          const off = Math.max(...channels.map((data, k) => bl.peak(data.map((value, i) => value - got.channels[k][i]))))
          // Browsers disagree by one step on how to scale integers.
          if (off > (bits === 32 ? 0 : 2 ** (2 - bits))) errors[label] = off
        }
      }
    }
    return errors
  })
  expect(errors).toEqual({})
})

test('floating-point WAV files keep what is above full scale', async ({ page }) => {
  const peak = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    const { channels } = await bl.audio.decode(new File([bl.wav([bl.sine(4410, rate, 440, 2)], rate, 32)], 'a.wav'))
    return bl.peak(channels[0])
  })
  expect(peak).toBeCloseTo(2, 3)
})

for (const [count, speakers] of [[3, 0x7], [4, 0x33], [5, 0x37], [6, 0x3f], [7, 0x13f], [8, 0x63f]]) {
  test(`a WAV file with ${count} channels becomes stereo with every channel in it`, async ({ page }) => {
    const results = await page.evaluate(
      async ([count, speakers]) => {
        const rate = bl.audio.sampleRate()
        // One second, so every tone has whole waves.
        const tones = Array.from({ length: count }, (_, k) => 440 * (k + 1))
        const channels = tones.map((hz) => bl.sine(rate, rate, hz, 0.1))
        const results = []
        for (const bits of [16, 24, 32]) {
          for (const mask of [0, speakers]) {
            const bytes = bl.wav(channels, rate, bits, { extensible: true, speakers: mask })
            const got = await bl.audio.decode(new File([bytes], 'a.wav'))
            const [left, right] = got.channels
            const levels = tones.map((hz) => [left, right].map((data) => bl.level(data, rate, hz)))
            // What is left once the tones are taken out is noise the decoder made up.
            const noise = [left, right].map((data, side) => {
              const power = data.reduce((sum, value) => sum + value * value, 0) / data.length
              return power - levels.reduce((sum, pair) => sum + pair[side] ** 2 / 2, 0)
            })
            results.push({
              format: `${bits} bits, speakers ${mask}`,
              shape: [got.channels.length, left.length - rate],
              silent: levels.flatMap((pair, k) => (Math.max(...pair) < 0.03 ? [k] : [])),
              apart: levels[0][1] < 1e-3 && levels[1][0] < 1e-3,
              clean: Math.max(...noise) < 1e-6,
            })
          }
        }
        return results
      },
      [count, speakers],
    )
    for (const { format, ...result } of results) {
      // The fourth channel of 5.1 is the subwoofer, which stereo leaves out by convention.
      expect(result, format).toEqual({ shape: [2, 0], silent: count === 6 ? [3] : [], apart: true, clean: true })
    }
  })
}

test('files at other sample rates keep their pitch, length and level', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const target = bl.audio.sampleRate()
    const results = []
    for (const rate of [8000, 22050, 44100, 48000, 96000, 192000]) {
      const file = new File([bl.wav([bl.sine(rate, rate)], rate, 24)], 'a.wav')
      const got = await bl.audio.decode(file)
      const [data] = got.channels
      results.push({ rate, right: got.rate === target, length: data.length / target, pitch: bl.pitch(data, target), peak: bl.peak(data) })
    }
    return results
  })
  for (const { rate, right, length, pitch, peak } of results) {
    expect(right, `${rate} Hz`).toBe(true)
    expect(length, `${rate} Hz`).toBeCloseTo(1, 3)
    expect(pitch, `${rate} Hz`).toBeCloseTo(440, 1)
    expect(peak, `${rate} Hz`).toBeCloseTo(0.5, 2)
  }
})

for (const kind of ['mp3', 'ogg', 'flac']) {
  test(`${kind.toUpperCase()} files play, whatever their name says`, async ({ page }) => {
    const results = await page.evaluate(async (kind) => {
      const bytes = await (await fetch(`fixtures/tone.${kind}`)).arrayBuffer()
      const results = []
      for (const name of [`tone.${kind}`, 'wrong.wav']) {
        const { rate, channels } = await bl.audio.decode(new File([bytes], name))
        // Whole waves from the middle, clear of what the encoder does at the ends.
        const middle = channels.map((data) => data.subarray(rate * 0.2, rate * 0.3))
        results.push({
          count: channels.length,
          seconds: channels[0].length / rate,
          left: bl.level(middle[0], rate, 440),
          right: bl.level(middle[1], rate, 880),
        })
      }
      return results
    }, kind)
    expect(results[1]).toEqual(results[0])
    expect(results[0].count).toBe(2)
    expect(results[0].left).toBeCloseTo(0.5, 1)
    expect(results[0].right).toBeCloseTo(0.25, 1)
    // Firefox and WebKit keep the silence an MP3 encoder adds, up to 50 ms; the others are the exact half second.
    expect(results[0].seconds).toBeGreaterThan(0.497)
    expect(results[0].seconds).toBeLessThan(kind === 'mp3' ? 0.555 : 0.503)
  })
}

test('empty and damaged files are refused, and a good file still opens after each', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    const good = bl.wav([bl.sine(4410, rate)], rate, 16)
    const wide = bl.wav([1, 2, 3].map((seed) => bl.noise(4410, seed)), rate, 24, { extensible: true })
    const bad = {
      empty: new Uint8Array(0),
      'one byte': new Uint8Array(1),
      text: new TextEncoder().encode('This is not audio at all. '.repeat(100)),
      zeros: new Uint8Array(5000),
      'start of a header': good.slice(0, 20),
      'header only': good.slice(0, 44),
      'no frames': bl.wav([new Float32Array(0)], rate, 16),
      'no header': good.slice(44),
      'three channels, header only': wide.slice(0, 68),
    }
    const results = {}
    for (const [name, bytes] of Object.entries(bad)) {
      results[name] = await bl.audio.decode(new File([bytes], 'a.wav')).then(
        (sample) => `opened with ${sample.channels[0].length} frames`,
        () => 'refused',
      )
      const after = await bl.audio.decode(new File([good], 'a.wav'))
      if (after.channels[0].length !== 4410) results[name] += ', broke the next file'
    }
    return results
  })
  for (const [name, result] of Object.entries(results)) expect(result, name).toBe('refused')
})

test('a WAV file that was cut short gives the audio it has', async ({ page }) => {
  const lengths = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    const cut = async (count) => {
      const channels = Array.from({ length: count }, (_, k) => bl.noise(9000, k + 1))
      const bytes = bl.wav(channels, rate, 16).subarray(0, 44 + 5000 * count * 2 + 1)
      return (await bl.audio.decode(new File([bytes], 'a.wav'))).channels[0].length
    }
    return [await cut(1), await cut(2), await cut(3)]
  })
  expect(lengths).toEqual([5000, 5000, 5000])
})
