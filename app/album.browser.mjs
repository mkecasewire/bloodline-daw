// Run after building with node app/album.browser.mjs.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { open } from '../tools/browser.mjs'
import { serve } from '../tools/serve.mjs'

// The keyboard focus stays in the table of the album through every change of it.
const server = serve(fileURLToPath(new URL('../dist', import.meta.url))).listen(0, '127.0.0.1')
await once(server, 'listening')
let page
try {
  page = await open('http://127.0.0.1:' + server.address().port)
  await page.run(`(async () => {
    const { openAlbum } = await import('./album.js')
    await openAlbum({ store: { songs: async () => ['One', 'Two', 'Three'].map((name, i) => ({ name, id: i + 1 })) } })
    for (const id of [1, 2, 3]) {
      document.querySelector('#album-panel #songs').value = id
      document.querySelector('#album-panel #add').click()
    }
  })()`)
  const focused = () => page.run(`document.activeElement.getAttribute('aria-label')`)
  const titles = () => page.run(`[...document.querySelectorAll('#album-panel tbody tr')].map(row => row.querySelector('input').value).join()`)
  const focus = label => page.run(`document.querySelector('#album-panel [aria-label="${label}"]').focus()`)

  await focus('Trim in dB · 1')
  await page.press('ArrowUp')
  await page.press('Tab')
  assert.equal(await focused(), 'Transition · 1')
  await focus('Move down · 1')
  await page.press(' ')
  assert.deepEqual([await titles(), await focused()], ['Two,One,Three', 'Move down · 2'])
  await page.press(' ')
  assert.deepEqual([await titles(), await focused()], ['Two,Three,One', 'Move up · 3'])
  await focus('Remove · 3')
  await page.press(' ')
  assert.deepEqual([await titles(), await focused()], ['Two,Three', 'Remove · 2'])
  assert.deepEqual(page.errors, [])
  console.log('The keyboard focus stays in the table of the album.')
} finally {
  await page?.close()
  server.closeAllConnections()
  server.close()
}
