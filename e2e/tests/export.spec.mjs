import { click, expect, test, visit } from './page.mjs'

test('an export is a valid WAV file with exactly what playback played', async ({ page }) => {
  await visit(page)
  await click(page)
  const result = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    bl.store.putSample(1, { rate, channels: [bl.noise(rate, 1), bl.noise(rate, 2)] })
    // At another rate, so it is converted on both ways.
    bl.store.putSample(2, { rate: 32000, channels: [bl.sine(32000, 32000, 440, 0.3)] })
    const words = bl.plan([bl.clip(1, 0, 1), bl.clip(2, 0.5, 0.8, { track: 1, offset: 0.1 })], { tracks: 2 })
    bl.setPlan(words)
    await bl.loaded(1)
    await bl.loaded(2)
    await bl.listen()
    bl.audio.play(0)
    await bl.until(() => bl.states.at(-1)?.position > 1.4)
    const heard = await bl.heard()
    const start = heard.left.findIndex((value) => value)

    const { wav, peak, missing } = await bl.audio.bounce(words)
    const view = new DataView(await wav.arrayBuffer())
    const text = (at) => String.fromCharCode(...new Uint8Array(view.buffer, at, 4))
    const header = {
      type: wav.type,
      tags: [text(0), text(8), text(12), text(36)],
      riffSize: view.getUint32(4, true) - view.byteLength,
      dataSize: view.getUint32(40, true) - view.byteLength,
      format: [20, 22, 32, 34].map((at) => view.getUint16(at, true)),
      sameRate: view.getUint32(24, true) === rate,
      seconds: (view.byteLength - 44) / 6 / rate,
    }
    const scale = Math.max(1, peak)
    let worst = 0
    for (let i = 0; i * 6 + 44 < view.byteLength; i++) {
      for (const [side, data] of [heard.left, heard.right].entries()) {
        const at = 44 + i * 6 + side * 3
        const value = ((view.getInt8(at + 2) << 16) | view.getUint16(at, true)) / 0x7fffff
        worst = Math.max(worst, Math.abs(value * scale - data[start + i]))
      }
    }
    const back = await bl.audio.decode(new File([wav], 'mix.wav'))
    return { header, missing, worst, peak, opened: [back.channels.length, back.channels[0].length / rate], reports: bl.reports }
  })
  expect(result.header).toEqual({
    type: 'audio/wav',
    tags: ['RIFF', 'WAVE', 'fmt ', 'data'],
    riffSize: -8,
    dataSize: -44,
    format: [1, 2, 6, 24],
    sameRate: true,
    seconds: expect.closeTo(1.3, 4),
  })
  expect(result.missing).toBe(0)
  expect(result.worst).toBeLessThan(2 ** -22)
  expect(result.opened).toEqual([2, expect.closeTo(1.3, 4)])
  expect(result.reports).toEqual([])
})

/** Exports ten minutes of eight tracks while they play, and measures what that does to the page and to the sound. */
async function exportWhilePlaying() {
  const rate = bl.audio.sampleRate()
  bl.store.putSample(1, { rate, channels: [bl.noise(rate * 60, 1), bl.noise(rate * 60, 2)] })
  const clips = Array.from({ length: 80 }, (_, i) => bl.clip(1, (i % 10) * 60, 60, { track: i % 8 }))
  const words = bl.plan(clips, { tracks: 8 })
  bl.setPlan(words)
  await bl.loaded(1)
  bl.audio.play(0)
  await bl.until(() => bl.states.at(-1)?.position > 0.3)
  await bl.listen()

  let slowest = 0
  let frames = 0
  let last = performance.now()
  let busy = true
  const frame = (now) => {
    if (!busy) return
    if (frames++) slowest = Math.max(slowest, now - last)
    last = now
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  const { wav } = await bl.audio.bounce(words)
  busy = false
  const { left, stall } = await bl.heard()
  return { slowest, frames, stall, silent: left.filter((value) => !value).length, seconds: (wav.size - 44) / 6 / rate }
}

test('a ten-minute export keeps the page responsive', { tag: '@alone' }, async ({ page }) => {
  await visit(page)
  await click(page)
  const { slowest, frames, seconds } = await page.evaluate(exportWhilePlaying)
  test.info().annotations.push({ type: 'slowest frame', description: `${Math.round(slowest)} ms of ${frames}` })
  expect(seconds).toBe(600)
  expect(frames).toBeGreaterThan(10)
  // A pause people notice; a frozen page would take seconds.
  expect(slowest).toBeLessThan(200)
})

test('playback goes on during a ten-minute export', { tag: '@alone' }, async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'In about one export of 75 WebKit holds up the sound for 70 to 280 ms; cause unknown')
  await visit(page)
  await click(page)
  const { stall, silent } = await page.evaluate(exportWhilePlaying)
  test.info().annotations.push({ type: 'longest hold-up of the audio thread', description: `${stall} ms` })
  expect(stall).toBeLessThan(60)
  expect(silent).toBeLessThan(10)
})

test('the demo loops are made in a worker', async ({ page }) => {
  await visit(page)
  const result = await page.evaluate(async () => {
    const { loadEngine } = await import('./audio.js')
    const worker = new Worker('./demo-worker.js', { type: 'module' })
    const loops = await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data)
      worker.onerror = ({ message }) => reject(Error(message))
      loadEngine().then((wasm) => worker.postMessage({ wasm, count: 4, bpm: 112, rate: 48000 }), reject)
    })
    worker.terminate()
    return loops.map(([left, right]) => ({ same: left.length === right.length, audible: bl.peak(left) > 0.05 }))
  })
  expect(result).toEqual(Array(4).fill({ same: true, audible: true }))
})
