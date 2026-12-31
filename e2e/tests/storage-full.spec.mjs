import { expect, test, visit, withFirefoxPrefs } from './page.mjs'

const LIMIT = 10 * 1024 * 1024

// Firefox gives a site a fifth of this.
test.use(withFirefoxPrefs({ 'dom.quotaManager.temporaryStorage.fixedLimit': (5 * LIMIT) / 1024 }))

test.beforeEach(async ({ page, browserName }) => {
  if (browserName === 'chromium') {
    const session = await page.context().newCDPSession(page)
    const { origin } = new URL(test.info().project.use.baseURL)
    await session.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: LIMIT })
  }
  if (browserName === 'webkit') {
    // It has no setting for this, so here the refusal is simulated; the rest is real.
    await page.addInitScript((limit) => {
      const { put } = IDBObjectStore.prototype
      let used = 0
      IDBObjectStore.prototype.put = function (value, key) {
        const request = put.call(this, value, key)
        used += [value].flat().reduce((sum, data) => sum + (data.byteLength ?? 0), 0)
        if (used > limit && !this.transaction.error) {
          const error = { value: new DOMException('full', 'QuotaExceededError') }
          Object.defineProperty(request, 'error', error)
          Object.defineProperty(this.transaction, 'error', error)
          queueMicrotask(() => this.transaction.abort())
        }
        return request
      }
    }, LIMIT)
  }
  await visit(page)
})

test('a sample that does not fit is reported and stays usable; what was saved is kept', async ({ page }) => {
  await page.evaluate(async () => {
    await bl.store.putSample(1, { rate: 48000, channels: [bl.noise(1000)] })
    await bl.store.saveProject(bl.project('fits', [1]))
  })
  const result = await page.evaluate(async () => {
    await bl.store.putSample(2, { rate: 48000, channels: [bl.noise(2 ** 22)] })
    return { usable: (await bl.store.sample(2)).channels[0].length, reports: bl.reports }
  })
  expect(result).toEqual({ usable: 2 ** 22, reports: [expect.stringMatching(/no storage space left/)] })
  await page.reload()
  await page.waitForFunction(() => globalThis.bl)
  expect(await page.evaluate(() => bl.onDisk())).toEqual({ name: 'fits', ids: [1], lost: [] })
})

test('a project that does not fit leaves the last one complete, with all its samples', async ({ page }) => {
  await page.evaluate(async () => {
    for (const id of [1, 2]) await bl.store.putSample(id, { rate: 48000, channels: [bl.noise(1000, id)] })
    await bl.store.saveProject(bl.project('last good', [1, 2]))
  })
  const result = await page.evaluate(async () => {
    // Random, so that no browser can store it in less.
    const noise = Array.from(bl.noise(2 ** 22), (value) => String.fromCharCode(97 + ((value + 0.5) * 26) % 26)).join('')
    const saved = await bl.store.saveProject(bl.project('too big', [2], { noise: noise + noise + noise }))
    return { saved, reports: bl.reports }
  })
  expect(result).toEqual({ saved: false, reports: [expect.stringMatching(/could not be saved: .*no storage space left/)] })
  await page.reload()
  await page.waitForFunction(() => globalThis.bl)
  expect(await page.evaluate(() => bl.onDisk())).toEqual({ name: 'last good', ids: [1, 2], lost: [] })
})

test('opening a song that exceeds the quota keeps the open song and its recording', async ({ page }) => {
  const result = await page.evaluate(async () => {
    await bl.store.putSample(1, { rate: 48000, channels: [bl.noise(256, 1)] })
    await bl.store.saveProject(bl.project('Mine', [1]))
    const audio = new Map([[1, { rate: 48000, channels: [bl.noise(2 ** 22, 2)] }]])
    const opened = await bl.store.openProject(bl.project('Too large', [1]), audio)
    return { opened, reports: bl.reports, disk: await bl.onDisk() }
  })
  expect(result).toEqual({
    opened: false,
    reports: [expect.stringMatching(/not opened: .*no storage space left/)],
    disk: { name: 'Mine', ids: [1], lost: [] },
  })
  await visit(page)
  expect(await page.evaluate(async () => (await bl.store.songs()).map(({ name }) => name))).toEqual(['Mine'])
  expect(await page.evaluate(async () => bl.same(bl.noise(256, 1), 0, (await bl.store.sample(1)).channels[0], 0))).toBe(256)
})
