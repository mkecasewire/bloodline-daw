// Opt in with WEBKIT_PANELS=all or a comma-separated list such as "mixer,limiter".
// Reuse the page check's demo, controls and readability checks in one size and theme.
import { expect, test } from './page.mjs'
import { readPng } from '../../tools/page_check.mjs'
import { PANELS, panelFaults } from '../../tools/page_check/panels.mjs'

// panelFaults normally drives Chromium through tools/browser.mjs. Start at the app on
// its first reload, after the script that watches the canvas is in place.
function panelPage(page) {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (['error', 'assert'].includes(message.type())) errors.push(message.text())
  })
  return {
    errors,
    send(method, { source }) {
      if (method !== 'Page.addScriptToEvaluateOnNewDocument') throw Error('Unknown page command ' + method)
      return page.addInitScript({ content: source })
    },
    reload: () => page.goto('/'),
    resize: (width, height) => page.setViewportSize({ width, height }),
    run: expression => page.evaluate(expression),
    click: (x, y) => page.mouse.click(x, y),
    type: text => page.keyboard.insertText(text),
    press: (key, modifiers) => page.keyboard.press(modifiers === 2 ? 'Control+' + key : key),
    picture: () => page.screenshot(),
    close: () => page.close(),
  }
}

const requested = process.env.WEBKIT_PANELS?.trim().toLowerCase()
if (requested) {
  test('WebKit opens the panels of the demo song @alone', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'webkit', 'The page check already covers Chromium.')
    test.setTimeout(300_000)
    const parts = requested.split(',').map(part => part.trim()).filter(Boolean)
    const only = PANELS.filter(({ name }) => parts.some(part => part === 'all' || name.toLowerCase().includes(part)))
    expect(only.length, 'No panel matches ' + requested).toBeGreaterThan(0)
    const faults = await panelFaults(() => panelPage(page), {
      only, readPng, theme: 'light', size: 'usual', folder: info.outputPath('panels'),
    })
    // A fault in one panel should not hide failures in later panels.
    expect(faults, 'Checked ' + only.length + ' WebKit panels').toEqual([])
  })
}
