import { test } from '@playwright/test'
const look = () => { const e = document.activeElement; return [e.ariaLabel || e.textContent.slice(0, 20), document.hasFocus()].join() }
test('diag', async ({ page }) => {
  await page.goto('/')
  await page.setContent('<button>a</button><button>b</button><p>x</p>')
  const plain = []
  for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); plain.push(await page.evaluate(look)) }
  console.log('DIAG plain', plain.join(' | '))
  await page.goto('/')
  await page.getByRole('button', { name: 'Project menu' }).waitFor({ state: 'attached' })
  await page.evaluate(() => { globalThis.log = []; for (const t of ['focusout', 'blur', 'keydown']) addEventListener(t, (e) => setTimeout(() => log.push([t, e.key ?? '', e.defaultPrevented].join(':')))) })
  const app = []
  for (let i = 0; i < 60; i++) { await page.keyboard.press('Tab'); app.push(await page.evaluate(look)) }
  console.log('DIAG app', app.slice(35).join(' | '), JSON.stringify((await page.evaluate(() => log)).slice(-12)))
})
