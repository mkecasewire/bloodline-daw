// The whole app without a pointer: no test here moves or presses a mouse.
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.setTimeout(60_000)

const errors = []
test.beforeEach(async ({ page }) => {
  errors.length = 0
  page.on('pageerror', (error) => errors.push(error))
  // Everything that is said, as a screen reader gets it: the next text soon takes the place of the last one on the page.
  await page.addInitScript(() => {
    globalThis.said = []
    new MutationObserver((changes) => {
      const regions = new Set(changes.map(({ target }) => (target.closest ? target : target.parentElement)?.closest('[aria-live]')))
      for (const region of regions) if (region?.textContent) said.push(region.textContent)
    }).observe(document, { subtree: true, childList: true, characterData: true })
  })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Play (Space)' })).toBeAttached()
})
test.afterEach(() => expect(errors).toEqual([]))

const focused = (page) => page.locator(':focus')

/** Waits until a text is said that was not asked for before. A failure lists what was said instead. */
const heard = (page, text) =>
  expect.poll(() => page.evaluate((text) => {
    const at = said.findIndex((x) => (typeof text === 'string' ? x.includes(text) : text.test(x)))
    if (at < 0) return said
    said.splice(0, at + 1)
    return 'heard'
  }, text), `Said: ${text}`).toBe('heard')

/** Presses keys one after another, a frame apart as people do. */
async function keys(page, ...list) {
  for (const key of list) {
    await page.keyboard.press(key)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  }
}

/** Runs a command by its name, through the search. */
async function run(page, name) {
  await keys(page, 'Control+k')
  await expect(focused(page)).toHaveAttribute('aria-label', /Find a command/)
  await page.keyboard.type(name)
  await keys(page, 'Enter')
}

/** Tabs until a control has the focus. */
async function tabTo(page, name) {
  for (let i = 0; i < 80; i++) {
    await keys(page, 'Tab')
    if (await page.evaluate((x) => [document.activeElement.ariaLabel, document.activeElement.textContent].includes(x), name)) return
  }
  throw new Error(`Tab never reaches ${name}`)
}

test('a small song is made, arranged and exported with the keyboard only', async ({ page }) => {
  await keys(page, 'Alt+Shift+T')
  await run(page, 'New note clip')
  await expect(focused(page)).toHaveAttribute('aria-label', 'Notes')
  await keys(page, 'n')
  await heard(page, 'C4, bar 1 beat 1')
  await keys(page, 'Shift+ArrowRight', 'n', 'ArrowUp', 'ArrowUp', 'n', 'ArrowUp', 'ArrowUp')
  await heard(page, 'E4, bar 1 beat 2')

  // Back in the arrangement: a copy after the clip, moved on, with the names saying where it is.
  await keys(page, 'Escape', 'Escape', 'Control+d')
  await keys(page, 'ArrowLeft', 'ArrowRight')
  await expect(focused(page)).toHaveAttribute('aria-roledescription', 'clip')
  const first = await focused(page).getAttribute('aria-label')
  await keys(page, 'Control+ArrowRight')
  await expect(focused(page)).not.toHaveAttribute('aria-label', first)
  await heard(page, await focused(page).getAttribute('aria-label'))
  await keys(page, 'ArrowLeft')
  await expect(focused(page)).toHaveAttribute('aria-label', /bar 1 beat 1 to/)

  await run(page, 'Export song or tracks')
  const file = page.waitForEvent('download')
  await tabTo(page, 'Export')
  await keys(page, 'Enter')
  const wav = await readFile(await (await file).path())
  expect(wav.toString('latin1', 0, 4)).toBe('RIFF')
  // Two bars at 120 beats a minute, and something to hear in them.
  expect(wav.length).toBeGreaterThan(4 * 44100 * 4)
  expect(wav.subarray(44, 200_000).some((byte) => byte > 8 && byte < 248)).toBe(true)
})

test('a shortcut is changed with the keyboard and kept after a reload', async ({ page }) => {
  await run(page, 'Preferences: Keyboard')
  await tabTo(page, 'Find a command or its keys')
  await page.keyboard.type('mixer or')
  const change = page.getByRole('button', { name: /^Change the keys of Mixer or arrangement/ })
  await tabTo(page, 'Change the keys of Mixer or arrangement, now M')
  await keys(page, 'Enter', 'Control+t')
  await heard(page, 'The browser keeps Ctrl+T')
  await keys(page, 'g')
  await heard(page, 'G already does: Clip launcher or arrangement')
  await tabTo(page, 'Leave it')
  await keys(page, 'Enter')
  await change.focus()
  await keys(page, 'Enter', 'Control+Shift+b')
  await heard(page, 'Ctrl+Shift+B now does: Mixer or arrangement')
  await keys(page, 'Escape', 'Control+Shift+b')
  const mixer = page.getByRole('button', { name: /^Mixer/ }).first()
  await expect(page.getByRole('slider', { name: /Main level/ })).toBeAttached()

  await page.reload()
  await expect(mixer).toBeAttached()
  // The controls are there a moment before the page takes keys. Then it has the focus.
  await expect(page.locator('#surface')).toBeFocused()
  await run(page, 'Preferences: Keyboard')
  await tabTo(page, 'Find a command or its keys')
  await page.keyboard.type('mixer or')
  await expect(page.getByRole('button', { name: 'Change the keys of Mixer or arrangement, now Ctrl+Shift+B' })).toBeAttached()
})

test('the arrow keys go through the groups of a menu', async ({ page }) => {
  await keys(page, 'Alt+Shift+t')
  await run(page, 'New note clip')
  await keys(page, 'Escape', 'Shift+F10', 'ArrowUp')
  await expect(focused(page)).toHaveAttribute('aria-label', 'Takes')
  // Up to the first group, each key to a group it was not on before. How many there are changes with the app.
  const groups = ['Takes']
  while (groups.at(-1) !== 'Edit' && groups.length < 12) {
    await keys(page, 'ArrowUp')
    await expect(focused(page)).not.toHaveAttribute('aria-label', groups.at(-1))
    groups.push(await focused(page).getAttribute('aria-label'))
  }
  expect(new Set(groups).size).toBe(groups.length)
  await expect(focused(page)).toHaveAttribute('aria-label', 'Edit')
  await keys(page, 'ArrowRight')
  await expect(focused(page)).toHaveAttribute('aria-label', 'Rename')
  await keys(page, 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown')
  await expect(focused(page)).toHaveAttribute('aria-label', 'Join')
  await keys(page, 'Enter')
  await heard(page, 'Select two clips first.')
  await keys(page, 'ArrowLeft')
  await expect(focused(page)).toHaveAttribute('aria-label', 'Edit')
  // By their names, as entries come and go.
  const downTo = async (name) => {
    for (let i = 0; i < 12 && (await focused(page).getAttribute('aria-label')) !== name; i++) await keys(page, 'ArrowDown')
    await expect(focused(page)).toHaveAttribute('aria-label', name)
  }
  await downTo('Time')
  await keys(page, 'ArrowRight')
  await expect(focused(page)).not.toHaveAttribute('aria-label', 'Time')
  await downTo('Repeat…')
  await keys(page, 'Enter')
  await expect(page.getByRole('button', { name: 'Repeat', exact: true })).toBeAttached()
})

test('Tab goes round the page and back, and every control has a name', async ({ page, browserName }) => {
  await keys(page, 'Alt+Shift+T')
  await run(page, 'New note clip')
  await keys(page, 'Escape', 'Escape')
  const seen = []
  // From the last control people get to the browser's own buttons. Playwright's Firefox stays there, on any page.
  let stays = false
  for (let i = 0; i < 150; i++) {
    await page.evaluate(() => (globalThis.before = document.activeElement))
    await keys(page, 'Tab')
    stays = browserName === 'firefox' && (await page.evaluate(() => before === document.activeElement && before !== document.body))
    if (stays) break
    const name = await page.evaluate(() => {
      const e = document.activeElement
      return e === document.body ? 'page' : e.ariaLabel || e.textContent.trim() || `no name: ${e.outerHTML.slice(0, 200)}`
    })
    if (seen.length > 3 && name === seen[0]) break
    seen.push(name)
  }
  expect(seen.filter((name) => name.startsWith('no name'))).toEqual([])
  expect(seen.length).toBeGreaterThan(30)
  expect(seen.length, seen.join(' | ')).toBeLessThan(150)
  // And back the same way.
  await keys(page, ...(stays ? ['Shift+Tab'] : ['Tab', 'Tab', 'Shift+Tab']))
  const name = await page.evaluate(() => document.activeElement.ariaLabel || document.activeElement.textContent.trim())
  expect(name).toBe(seen.at(stays ? -2 : 1))
})

test('a fade is drawn with the keyboard only', async ({ page }) => {
  await run(page, 'Load the demo song')
  await expect(page.getByRole('slider', { name: 'Bass volume' })).toBeAttached({ timeout: 30_000 })
  // The page takes no edits until the demo is whole.
  await expect(page.locator('#hold[open]')).toHaveCount(0)
  await keys(page, 'ArrowDown', 'ArrowDown', 'Home', 'a')
  await expect(focused(page)).toHaveAttribute('aria-label', /automation$/)
  await keys(page, 'n')
  await heard(page, /^Volume of .*, bar 1 beat 1, .*, 1 of 1$/)
  await keys(page, '.', '.', 'n', 'ArrowDown', 'ArrowDown', 'Shift+ArrowDown')
  await heard(page, /2 of 2$/)
  await keys(page, 't')
  await page.keyboard.type('-12')
  await keys(page, 'Enter')
  await heard(page, /−12\.0 dB, 2 of 2$/)
  await expect(focused(page)).toHaveAttribute('aria-label', /automation$/)
  await keys(page, 'Control+ArrowLeft')
  await heard(page, /bar 1 beat 1, .*, 1 of 2$/)
})

test('while a panel is open, no key changes the song behind it, and Escape closes the panel', async ({ page }) => {
  await run(page, 'Add instrument track')
  await expect(page.getByRole('button', { name: 'Mute Instrument 1' })).toBeAttached()
  await run(page, 'Try a variant…')
  const panel = page.locator('#variants')
  await panel.getByRole('textbox', { name: 'New variant name' }).fill('Second')
  await panel.getByRole('button', { name: 'Try a variant' }).press('Enter')
  await expect(panel).toHaveCount(0)
  await run(page, 'Try a variant…')
  await panel.getByRole('button', { name: 'What is different' }).press('Enter')
  await expect(panel.getByText('The tracks and clips match.')).toBeVisible()
  await keys(page, 'Alt+Shift+T')
  await keys(page, 'Escape')
  await expect(panel).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Mute Instrument 2' })).toHaveCount(0)
})
