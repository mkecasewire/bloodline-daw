import { expect, test, visit } from './page.mjs'

// Reuse sample 1 in every song. A mix-up of storage keys should fail even if the song names look right.
async function save(page, name, seed) {
  expect(await page.evaluate(async ({ name, seed }) => {
    await bl.store.putSample(1, { rate: 48000, channels: [bl.noise(256, seed)] })
    return bl.store.saveProject(bl.project(name, [1]))
  }, { name, seed })).toBe(true)
}

async function check(page, name, seed) {
  expect(await page.evaluate(() => bl.onDisk())).toEqual({ name, ids: [1], lost: [] })
  expect(await page.evaluate(async (seed) => {
    const { rate, channels } = await bl.store.sample(1)
    return [rate, channels[0].length, bl.same(bl.noise(256, seed), 0, channels[0], 0)]
  }, seed)).toEqual([48000, 256, 256])
}

test('a copy keeps its recording when the original is deleted and another song uses the same sample number', async ({ page }) => {
  await visit(page)
  await save(page, 'Voice', 1)
  const original = await page.evaluate(() => bl.store.song())
  await page.evaluate(() => bl.store.newSong())
  await save(page, 'Bass', 2)
  const bass = await page.evaluate(() => bl.store.song())
  await page.evaluate((id) => bl.store.copySong(id), original)
  expect(await page.evaluate((id) => bl.store.deleteSong(id), original)).toBe(true)
  await visit(page)
  await check(page, 'Bass', 2)
  const songs = await page.evaluate(() => bl.store.songs())
  expect(songs.map(({ name }) => name).sort()).toEqual(['Bass', 'Voice copy'])
  await page.evaluate((id) => bl.store.openSong(id), songs.find(({ id }) => id !== bass).id)
  await check(page, 'Voice copy', 1)
})

test('two windows can edit different songs but cannot delete a song open in the other', async ({ page, context }) => {
  await visit(page)
  await save(page, 'First', 1)
  const first = await page.evaluate(() => bl.store.song())
  await page.evaluate(() => bl.store.newSong())
  await save(page, 'Second', 2)
  const second = await page.evaluate(() => bl.store.song())
  const other = await context.newPage()
  await visit(other)
  await other.evaluate((id) => bl.store.openSong(id), first)
  expect(await page.evaluate((id) => bl.store.deleteSong(id), first)).toBe(false)
  await Promise.all([save(other, 'First edited', 3), save(page, 'Second edited', 4)])
  await other.close()
  await visit(page)
  await page.evaluate((id) => bl.store.openSong(id), second)
  await check(page, 'Second edited', 4)
  await page.evaluate((id) => bl.store.openSong(id), first)
  await check(page, 'First edited', 3)
})

test('a private song survives reload but stays out of other windows and later private sessions', async ({ browser, page }) => {
  await visit(page)
  await save(page, 'Outside', 1)
  const privateWindow = await browser.newPage({ baseURL: test.info().project.use.baseURL })
  await visit(privateWindow)
  expect(await privateWindow.evaluate(() => bl.store.songs())).toEqual([])
  await save(privateWindow, 'Private', 2)
  await visit(privateWindow)
  await check(privateWindow, 'Private', 2)
  await privateWindow.close()
  const fresh = await browser.newPage({ baseURL: test.info().project.use.baseURL })
  await visit(fresh)
  expect(await fresh.evaluate(() => bl.store.songs())).toEqual([])
  await fresh.close()
  await visit(page)
  await check(page, 'Outside', 1)
})

test('closing during FLAC packing keeps every frame of the recording', async ({ page, context }) => {
  await visit(page)
  expect(await page.evaluate(async () => {
    const pcm = Float32Array.from({ length: 48000 }, (_, i) => (i % 256) / 32768)
    await bl.store.putSample(1, { rate: 48000, channels: [pcm] })
    return bl.store.saveProject(bl.project('Take', [1]))
  })).toBe(true)
  // Open the store with the app's FLAC worker. Hold the verified result just before it replaces the raw audio.
  await page.goto('/wav.js')
  const format = await page.evaluate(async () => {
    const { openStore } = await import('/store.js')
    const { createFlacStorage } = await import('/flac-storage.js')
    const { loadEngine } = await import('/audio.js')
    const flac = createFlacStorage(loadEngine)
    const { compress } = flac
    return new Promise((resolve, reject) => {
      flac.compress = async (raw) => {
        const encoded = await compress(raw).catch(reject)
        resolve(encoded?.format)
        return new Promise(() => {})
      }
      openStore(reject, Date.now, undefined, { flac }).catch(reject)
    })
  })
  expect(format).toBe('flac')
  await page.close()
  const next = await context.newPage()
  await visit(next)
  expect(await next.evaluate(() => bl.onDisk())).toEqual({ name: 'Take', ids: [1], lost: [] })
  expect(await next.evaluate(async () => {
    const { rate, channels: [pcm] } = await bl.store.sample(1)
    return [rate, pcm.length, pcm.every((v, i) => v === (i % 256) / 32768)]
  })).toEqual([48000, 48000, true])
})
