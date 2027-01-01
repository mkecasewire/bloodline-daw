// BLOODLINE_BROWSER=/path/to/chromium node --test web/host.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { open } from '../tools/browser.mjs'
import { serve } from '../tools/serve.mjs'

async function reopen() {
  const { semantics } = await import('/blood-ui/host.js')
  const { ROLE, CTRL_OVERLAY } = await import('/blood-ui/abi.js')
  const base = document.createElement('div'), overlay = document.createElement('div')
  document.body.append(base, overlay)
  const sync = semantics(base, overlay, () => {}, () => {})
  const button = (id, name, flags = CTRL_OVERLAY) =>
    ({ id, name, flags, value: '', role: ROLE.button, rect: [0, Number(id), 80, 20] })
  const closed = { controls: [button(1n, 'Project menu', 0)], focus: 1n }
  sync(closed)
  const opener = base.firstChild
  const results = []
  for (const [name, count] of [['New project', 12], ['Sound', 1000], ['Command', 13]]) {
    const controls = Array.from({ length: count }, (_, i) => button(BigInt(i + 2), name + i))
    const frame = { controls, focus: 3n, modal: true }
    sync(frame)
    const nodes = [...overlay.children]
    const snapshot = overlay.innerHTML
    sync(closed)
    const restored = base.firstChild === opener && document.activeElement === opener && !overlay.children.length
    sync(structuredClone(frame))
    results.push(restored && overlay.innerHTML === snapshot && document.activeElement === nodes[1] &&
      nodes.every((b, i) => b === overlay.children[i] && b.ariaLabel === name + i))
    sync(closed)
  }
  sync.destroy()
  return results
}

test('menu, sound list and search restore buttons, order and keyboard focus', {
  skip: !process.env.BLOODLINE_BROWSER && 'Set BLOODLINE_BROWSER to Chrome or Chromium',
}, async t => {
  const server = serve(fileURLToPath(new URL('.', import.meta.url)))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const page = await open('http://127.0.0.1:' + server.address().port + '/blood-ui/abi.js')
  try {
    assert.deepEqual(await page.run('(' + reopen.toString() + ')()'), [true, true, true])
  } finally {
    await page.close()
  }
})

// Every place that the project menu has had since the page began.
function watchMenu() {
  window.places = []
  document.addEventListener('DOMContentLoaded', () => new MutationObserver(() => {
    const menu = document.querySelector('#access button[aria-label="Project menu"]')
    const x = menu && Math.round(menu.getBoundingClientRect().x)
    if (menu && !places.includes(x)) places.push(x)
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true }))
}

test('the project menu stays where the first picture has it', {
  skip: !process.env.BLOODLINE_BROWSER && 'Set BLOODLINE_BROWSER to Chrome or Chromium',
}, async t => {
  const server = serve(fileURLToPath(new URL('../dist', import.meta.url)))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const page = await open('about:blank')
  try {
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${watchMenu})()` })
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/' })
    const places = await page.run(`new Promise(done => {
      const look = () => window.places?.length ? setTimeout(() => done(places), 1000) : setTimeout(look, 20)
      look()
    })`)
    assert.equal(places.length, 1, 'Expected one place, got x = ' + places)
  } finally {
    await page.close()
  }
})
