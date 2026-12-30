import { click, expect, test, visit } from './page.mjs'

test('a project and its samples come back after a reload, and play', async ({ page }) => {
  await visit(page)
  const saved = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    await bl.store.putSample(3, { rate, channels: [bl.noise(rate, 1), bl.noise(rate, 2)] })
    return bl.store.saveProject(bl.project('song', [3]))
  })
  expect(saved).toBe(true)
  await page.reload()
  await page.waitForFunction(() => globalThis.bl)
  await click(page)
  const result = await page.evaluate(async () => {
    const rate = bl.audio.sampleRate()
    const { rate: was, channels } = await bl.store.sample(3)
    const exact = [1, 2].map((seed, k) => bl.same(bl.noise(rate, seed), 0, channels[k], 0))
    bl.setPlan(bl.plan([bl.clip(3, 0, 1)]))
    await bl.loaded(3)
    await bl.listen()
    bl.audio.play(0)
    await bl.until(() => bl.states.at(-1)?.position > 1.1)
    const { left } = await bl.heard()
    const played = bl.same(channels[0], 0, left, left.findIndex((value) => value))
    return { disk: await bl.onDisk(), sameRate: was === rate, rate, exact, played, reports: bl.reports }
  })
  expect(result.disk).toEqual({ name: 'song', ids: [3], lost: [] })
  expect(result.sameRate).toBe(true)
  expect(result.exact).toEqual([result.rate, result.rate])
  expect(result.played).toBe(result.rate)
  expect(result.reports).toEqual([])
})

test('saving forgets samples the project no longer lists, but not one added meanwhile', async ({ page }) => {
  await visit(page)
  const found = await page.evaluate(async () => {
    for (const id of [1, 2]) await bl.store.putSample(id, { rate: 48000, channels: [bl.noise(100, id)] })
    const saving = bl.store.saveProject(bl.project('song', [2]))
    const adding = bl.store.putSample(3, { rate: 48000, channels: [bl.noise(100, 3)] })
    await Promise.all([saving, adding])
    const db = await new Promise((resolve) => (indexedDB.open('bloodline').onsuccess = ({ target }) => resolve(target.result)))
    const keys = db.transaction('samples').objectStore('samples').getAllKeys()
    await new Promise((resolve) => (keys.onsuccess = resolve))
    db.close()
    return keys.result.map((key) => key.split(':').at(-1)).sort()
  })
  expect(found).toEqual(['2', '3'])
})

test('samples of any length come back exactly', async ({ page }) => {
  await visit(page)
  const piece = 2 ** 19
  const lengths = [1, piece - 1, piece, piece + 1, piece * 2 + 5]
  await page.evaluate(async (lengths) => {
    for (const [i, frames] of lengths.entries()) {
      await bl.store.putSample(i + 1, { rate: 44100, channels: [bl.noise(frames, i), bl.noise(frames, i + 50)] })
    }
    await bl.store.saveProject(bl.project('lengths', lengths.map((_, i) => i + 1)))
  }, lengths)
  await page.reload()
  await page.waitForFunction(() => globalThis.bl)
  const same = await page.evaluate(async (lengths) => {
    const same = []
    for (const [i, frames] of lengths.entries()) {
      const { rate, channels } = await bl.store.sample(i + 1)
      const [left, right] = channels
      same.push(rate === 44100 && left.length === frames && right.length === frames && channels.length === 2 &&
        bl.same(bl.noise(frames, i), 0, left, 0) === frames && bl.same(bl.noise(frames, i + 50), 0, right, 0) === frames)
    }
    return same
  }, lengths)
  expect(same).toEqual(lengths.map(() => true))
})

test('a project from the first version of the database still opens with its audio', async ({ page }) => {
  // Any file from the same address, so that the database can be made before the store opens it.
  await page.goto('/wav.js')
  await page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const request = indexedDB.open('bloodline', 1)
      request.onupgradeneeded = () => {
        for (const name of ['project', 'samples']) request.result.createObjectStore(name)
      }
      request.onsuccess = () => resolve(request.result)
    })
    const old = { project: { name: 'old', bpm: 120, tracks: [], clips: [] }, samples: [{ id: 5 }] }
    const tx = db.transaction(['project', 'samples'], 'readwrite')
    tx.objectStore('project').put(new TextEncoder().encode(JSON.stringify(old)), 'current')
    tx.objectStore('samples').put({ rate: 22050, channels: [Float32Array.from({ length: 700 }, (_, i) => i)] }, 5)
    await new Promise((resolve) => (tx.oncomplete = resolve))
    db.close()
  })
  await visit(page)
  const { disk, sample } = await page.evaluate(async () => {
    const { rate, channels } = await bl.store.sample(5)
    return { disk: await bl.onDisk(), sample: [rate, channels[0].length, channels[0][699]] }
  })
  expect(disk).toEqual({ name: 'old', ids: [5], lost: [] })
  expect(sample).toEqual([22050, 700, 699])
})

test('reloading again and again keeps the right to save', async ({ page }) => {
  await visit(page)
  for (let i = 0; i < 4; i++) {
    expect(await page.evaluate((i) => bl.store.saveProject(bl.project(`visit ${i}`, [])), i)).toBe(true)
    await page.reload()
    await page.waitForFunction(() => globalThis.bl)
    expect(await page.evaluate(() => [bl.store.writable(), bl.reports])).toEqual([true, []])
    expect((await page.evaluate(() => bl.onDisk())).name).toBe(`visit ${i}`)
  }
})

test('a second tab warns and changes nothing, and saving goes on in the first', async ({ page, context }) => {
  await visit(page)
  await page.evaluate(async () => {
    await bl.store.putSample(1, { rate: 48000, channels: [bl.noise(100)] })
    await bl.store.saveProject(bl.project('first', [1]))
  })
  const second = await context.newPage()
  await visit(second)
  const tried = await second.evaluate(async () => {
    const before = await bl.onDisk()
    const saved = await bl.store.saveProject(bl.project('second', []))
    await bl.store.putSample(1, { rate: 1, channels: [new Float32Array(1)] })
    const mayWrite = bl.store.writable()
    await bl.store.newSong()
    return { before, saved, mayWrite, mayWriteNew: bl.store.writable(), reports: bl.reports }
  })
  expect(tried).toEqual({
    before: { name: 'first', ids: [1], lost: [] },
    saved: false,
    mayWrite: false,
    // A song of its own is not in anyone's way.
    mayWriteNew: true,
    reports: [expect.stringMatching(/already open in another tab/)],
  })
  expect(await page.evaluate(() => bl.store.saveProject(bl.project('first again', [1])))).toBe(true)
  await page.close()
  await second.close()

  const third = await context.newPage()
  await visit(third)
  const result = await third.evaluate(async () => ({
    disk: await bl.onDisk(),
    rate: (await bl.store.sample(1)).rate,
    writable: bl.store.writable(),
  }))
  expect(result).toEqual({ disk: { name: 'first again', ids: [1], lost: [] }, rate: 48000, writable: true })
})

test('of two tabs opened together, exactly one may save', async ({ context }) => {
  const pages = await Promise.all([context.newPage(), context.newPage()])
  await Promise.all(pages.map((page) => visit(page)))
  const writable = await Promise.all(pages.map((page) => page.evaluate(() => bl.store.writable())))
  expect(writable.sort()).toEqual([false, true])
})

test('a tab closed in the middle of a save leaves a whole project behind', async ({ page, context }) => {
  await visit(page)
  await page.evaluate(async () => {
    await bl.store.putSample(1, { rate: 48000, channels: [bl.noise(100)] })
    await bl.store.putSample(2, { rate: 48000, channels: [bl.noise(100)] })
    await bl.store.saveProject(bl.project('old', [1, 2]))
  })
  await page.close()
  // Closed after a growing number of turns of the page's event loop, so the end falls into different steps.
  for (const turns of [0, 1, 2, 4, 8, 16, 32, 64, 128]) {
    const tab = await context.newPage()
    await visit(tab)
    await tab.evaluate(async (turns) => {
      const { breathe } = await import('./wasm.js')
      const { ids } = await bl.onDisk()
      const added = Math.max(...ids) + 1
      // Drops the oldest sample and adds a large one.
      const next = [...ids.slice(1), added]
      bl.store.putSample(added, { rate: 48000, channels: [bl.noise(2 ** 21)] })
      bl.store.saveProject(bl.project(`with ${added}`, next))
      for (let i = 0; i < turns; i++) await breathe()
    }, turns)
    await tab.close()

    const next = await context.newPage()
    await visit(next)
    const disk = await next.evaluate(() => bl.onDisk())
    expect(disk.lost, `${disk.name} after ${turns} turns`).toEqual([])
    expect(disk.ids).toHaveLength(2)
    await next.close()
  }
})

// A known fault in all three browsers: saving takes several steps, and a closing page does not get past the first. An
// early `commit()` is not the answer: Firefox then reports success although one of the writes failed.
test.fixme('an edit saved while the page closes is kept', async ({ page }) => {
  await visit(page)
  await page.evaluate(async () => {
    await bl.store.putSample(1, { rate: 48000, channels: [bl.noise(100)] })
    await bl.store.saveProject(bl.project('before', [1]))
    // What web/main.js does with a change that is still waiting to be saved.
    addEventListener('pagehide', () => bl.store.saveProject(bl.project('last edit', [1])))
  })
  await page.reload()
  await page.waitForFunction(() => globalThis.bl)
  expect(await page.evaluate(() => bl.onDisk())).toEqual({ name: 'last edit', ids: [1], lost: [] })
})
