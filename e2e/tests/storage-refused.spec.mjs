import { expect, test, visit, withFirefoxPrefs } from './page.mjs'

// Firefox has a setting that blocks all site data. In the others a sandboxed page is refused the same way.
test.use(withFirefoxPrefs({ 'network.cookie.cookieBehavior': 2 }))

test('the user is told once and why, and the session works from memory', async ({ page, browserName }) => {
  if (browserName !== 'firefox') {
    await page.route('**/*', async (route) => {
      const response = await route.fetch()
      const headers = { ...response.headers(), 'content-security-policy': 'sandbox allow-scripts', 'access-control-allow-origin': '*' }
      await route.fulfill({ response, headers })
    })
  }
  await visit(page)
  const result = await page.evaluate(async () => {
    const refused = await new Promise((resolve) => {
      try {
        const request = indexedDB.open('probe')
        request.onsuccess = () => resolve(false)
        request.onerror = () => resolve(true)
      } catch {
        resolve(true)
      }
    })
    const opening = [...bl.reports]
    const saved = await bl.store.saveProject(bl.project('lost', []))
    await bl.store.putSample(1, { rate: 48000, channels: [bl.noise(100)] })
    const frames = (await bl.store.sample(1)).channels[0].length
    return { refused, opening, saved, frames, project: await bl.store.project(), later: bl.reports.length }
  })
  expect(result.refused).toBe(true)
  expect(result.opening).toEqual([expect.stringMatching(/cannot be saved in the browser: .*It will be lost when you close/)])
  expect(result).toMatchObject({ saved: false, frames: 100, project: undefined, later: 1 })
})
