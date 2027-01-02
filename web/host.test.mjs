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

async function unnamed() {
  const { semantics } = await import('/blood-ui/host.js')
  const { ROLE } = await import('/blood-ui/abi.js')
  const base = document.createElement('div')
  const sync = semantics(base, document.createElement('div'), () => {}, () => {})
  sync({ focus: 0n, controls: [{ id: 1n, name: '', flags: 0, value: 'Band 3\u00a0', role: ROLE.button, rect: [0, 0, 80, 20] }] })
  const { ariaLabel, ariaDescription } = base.firstChild
  sync.destroy()
  return [ariaLabel, ariaDescription]
}

test('a tab that says its text only as a value has it for a name, once', {
  skip: !process.env.BLOODLINE_BROWSER && 'Set BLOODLINE_BROWSER to Chrome or Chromium',
}, async t => {
  const server = serve(fileURLToPath(new URL('.', import.meta.url)))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const page = await open('http://127.0.0.1:' + server.address().port + '/blood-ui/abi.js')
  try {
    assert.deepEqual(await page.run('(' + unnamed.toString() + ')()'), ['Band 3', null])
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

async function syncMutationsAndFresh() {
  const { semantics } = await import('/blood-ui/host.js')
  const { ROLE, A11Y_FLAG } = await import('/blood-ui/abi.js')
  const base = document.createElement('div'), overlay = document.createElement('div')
  document.body.append(base, overlay)
  const sync = semantics(base, overlay, () => {}, () => {})
  const clip = (id, x, flags = A11Y_FLAG.selectable) =>
    ({ id, name: `Clip ${id}`, flags, value: '\u0001clip\u0001\u0001\u0001Audio clip', role: ROLE.button, rect: [x, 40, 80, 20] })
  sync({ controls: [clip(1n, 0), clip(2n, 90), clip(3n, 180), clip(4n, 270)], focus: 0n })
  const mut = { child: 0, attrs: {} }
  const obs = new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'childList') mut.child++
      else if (m.type === 'attributes') mut.attrs[m.attributeName] = (mut.attrs[m.attributeName] || 0) + 1
    }
  })
  obs.observe(base, { subtree: true, childList: true, attributes: true })
  const finalFrame = { controls: [clip(2n, 10), clip(3n, 100), clip(4n, 190)], focus: 0n }
  sync(finalFrame)
  await Promise.resolve()
  obs.disconnect()
  const settledHtml = base.innerHTML
  sync.destroy()
  base.remove()
  overlay.remove()

  const freshBase = document.createElement('div'), freshOverlay = document.createElement('div')
  document.body.append(freshBase, freshOverlay)
  const freshSync = semantics(freshBase, freshOverlay, () => {}, () => {})
  freshSync(finalFrame)
  const freshHtml = freshBase.innerHTML
  freshSync.destroy()
  freshBase.remove()
  freshOverlay.remove()
  return { mut, matchesFresh: settledHtml === freshHtml }
}

test('sync drops removed leading controls without moving siblings or rewriting unchanged ARIA attributes', {
  skip: !process.env.BLOODLINE_BROWSER && 'Set BLOODLINE_BROWSER to Chrome or Chromium',
}, async t => {
  const server = serve(fileURLToPath(new URL('.', import.meta.url)))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const page = await open('http://127.0.0.1:' + server.address().port + '/blood-ui/abi.js')
  try {
    const { mut, matchesFresh } = await page.run('(' + syncMutationsAndFresh.toString() + ')()')
    assert.equal(mut.child, 1, 'Expected only the removed clip childList mutation, got ' + JSON.stringify(mut))
    assert.equal(mut.attrs['aria-pressed'] ?? 0, 0)
    assert.equal(mut.attrs['aria-description'] ?? 0, 0)
    assert.equal(mut.attrs.role ?? 0, 0)
    assert.equal(mut.attrs.style, 3, 'Expected only transform style updates on the 3 moved clips')
    assert.equal(matchesFresh, true)
  } finally {
    await page.close()
  }
})


/** Plays a song with a moving volume in the app itself, stops it in the middle of a wait, and gives what the hidden elements say. */
async function stopPlaying(scrolls) {
  const { openWindow } = await import('/blood-ui/window.js')
  const { semantics, forKeys } = await import('/blood-ui/host.js')
  const { settling } = await import('/blood-ui/settle.js')
  const { lend, pull } = await import('/wasm.js')
  const ui = await openWindow(await (await fetch('/app.wasm')).arrayBuffer(), 1440, 900, false)
  const { exports: x, handle } = ui
  let time = 20
  ui.step(time)
  x.app_template(handle, 2)
  const saved = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (p, n) => x.app_save(handle, p, n))))
  for (const track of saved.project.tracks.slice(0, 3)) {
    track.lanes = [{ target: 0, param: 0, points: Array.from({ length: 32 }, (_, i) => ({ beat: i, value: i % 2 })) }]
  }
  if (!lend(x, [new TextEncoder().encode(JSON.stringify(saved))], (p, n) => x.app_load(handle, p, n))) throw Error('The app refused the song')

  const surface = () => {
    const base = document.createElement('div'), overlay = document.createElement('div')
    document.body.append(base, overlay)
    // The order of the attributes does not matter.
    const says = () => [...base.children, ...overlay.children].map((b) => [b.localName, ...[...b.attributes].map((a) => a.name + '=' + a.value).sort()].join(' '))
    return { sync: semantics(base, overlay, () => {}, () => {}), says }
  }
  const page = surface()
  let due = Infinity, frame
  const settled = settling((ms) => { due = time + ms }, () => time)
  const draw = () => {
    due = Infinity
    frame = ui.step(time)
    page.sync({ ...frame, controls: settled(forKeys(frame.controls), frame.focus, '1440 900') })
  }
  const anew = () => {
    const other = surface()
    other.sync({ ...frame, controls: forKeys(frame.controls) })
    return other.says()
  }
  draw()
  const before = page.says()
  const seen = new Set()
  for (let i = 1; i <= 62; i++) {
    time += 16
    x.app_transport(handle, i * 0.016, 1)
    if (scrolls) x.app_wheel(handle, 700, 400, 20, 0, 0)
    draw()
    seen.add(page.says().join())
  }
  const waiting = page.says(), wanted = anew()
  x.app_transport(handle, 62 * 0.016, 0)
  // As the page does it: the next picture comes when the wait is over.
  let pictures = 0
  for (draw(); due < Infinity && pictures < 20; pictures++) {
    time = due
    draw()
  }
  return { before, waiting, wanted, seen: seen.size, pictures, after: page.says(), fresh: anew() }
}

test('after playing stops, the hidden elements equal those of a page drawn anew', {
  skip: !process.env.BLOODLINE_BROWSER && 'Set BLOODLINE_BROWSER to Chrome or Chromium',
}, async t => {
  const server = serve(fileURLToPath(new URL('../dist', import.meta.url)))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const page = await open('http://127.0.0.1:' + server.address().port + '/blood-ui/abi.js')
  try {
    for (const scrolls of [false, true]) {
      const { before, waiting, wanted, seen, pictures, after, fresh } = await page.run(`(${stopPlaying})(${scrolls})`)
      assert.notDeepEqual(waiting, before, 'they follow while the song plays')
      assert.notDeepEqual(waiting, wanted, 'but some still wait when it stops')
      assert(seen <= 6, `A second of playing changed them ${seen} times`)
      assert(pictures < 20, 'They never settled')
      assert.deepEqual(after, fresh)
    }
  } finally {
    await page.close()
  }
})
