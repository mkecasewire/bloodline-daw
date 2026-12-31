import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { open } from '../browser.mjs'
import { file, music } from '../file_speed.mjs'
import { watch } from '../large_song.mjs'
import { serve } from '../serve.mjs'
import { percentile, surface } from './cases.mjs'

// These two functions run in the page. Watch the buttons in the frame that first shows the result,
// so polling from Node does not add a round trip to either measurement.
async function seed() {
  const { openStore } = await import(location.origin + '/store.js')
  const store = await openStore(console.warn)
  const bytes = new Uint8Array(await (await fetch('/song')).arrayBuffer())
  await store.saveProject(bytes)
  store.close()
}

async function measure() {
  const frame = () => new Promise(requestAnimationFrame)
  const visible = text => [...document.querySelectorAll('button')].some(b => b.ariaLabel?.includes(text))
  while (!window.app || !seen.app_load.length || !visible('Song map')) await frame()
  const opening = performance.now()
  const { works } = await frames(24, i => point('wheel', 900, 400, { deltaX: i < 12 ? 60 : -60 }))
  const dataTransfer = new DataTransfer()
  dataTransfer.items.add(new File([await (await fetch('/tone')).blob()], 'Speed tone.wav'))
  const start = performance.now()
  window.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true, clientX: 700, clientY: 400 }))
  while (!visible('Speed tone')) await frame()
  window.result = { opening, works, importing: performance.now() - start }
}

export async function browser(dir, add) {
  const song = await surface(dir, ({ x, h, save }) => {
    assert(x.app_template(h, 2))
    return save()
  })
  const tone = file('wav16', 48000, music(48000, 2))
  const files = serve(dir)
  const server = createServer((request, response) => {
    if (request.url === '/seed') response.end('<!doctype html>')
    else if (request.url === '/song') response.end(song)
    else if (request.url === '/tone') response.end(tone)
    else files.emit('request', request, response)
  })
  let page
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const url = 'http://127.0.0.1:' + server.address().port + '/'
    page = await open(url + 'seed')
    const ready = Date.now() + 5000
    while (!await page.run('location.pathname === "/seed"').catch(() => false)) {
      if (Date.now() > ready) throw Error('Could not open storage')
      await delay(20)
    }
    await page.run('(' + seed + ')()')
    const source = '(' + watch + ')(); (' + measure + ')().catch(e => window.result = {error: String(e)})'
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source })
    await page.send('Page.navigate', { url })
    const end = Date.now() + 30000
    while (Date.now() < end) {
      await delay(50)
      const result = await page.run('window.result').catch(() => null)
      if (!result) continue
      if (result.error) throw Error(result.error)
      add('Open stored song', result.opening, 1000)
      add('Scroll (p95 frame work)', percentile(result.works.slice(4), 0.95), 16)
      add('Import two seconds of WAV', result.importing, 100)
      return
    }
    throw Error('Timed out opening or importing. ' + page.errors.join(' '))
  } finally {
    server.close()
    await page?.close()
  }
}
