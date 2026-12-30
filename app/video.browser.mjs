// The video of the song in a real browser. Run after building with node app/video.browser.mjs.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { open } from '../tools/browser.mjs'
import { serve } from '../tools/serve.mjs'

async function until(description, read) {
  const end = Date.now() + 30000
  do {
    const value = await read()
    if (value) return value
    await delay(50)
  } while (Date.now() < end)
  throw Error('Expected ' + description)
}

// Eight seconds of a moving picture with a tone.
const record = `(async () => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 160, height: 90 })
  const g = canvas.getContext('2d')
  const timer = setInterval(() => { g.fillStyle = 'hsl(' + performance.now() / 20 + ' 50% 50%)'; g.fillRect(0, 0, 160, 90) }, 33)
  const audio = new AudioContext()
  const out = audio.createMediaStreamDestination()
  const tone = audio.createOscillator()
  tone.connect(out)
  tone.start()
  const recorder = new MediaRecorder(new MediaStream([...canvas.captureStream(30).getTracks(), ...out.stream.getTracks()]), { mimeType: 'video/webm' })
  const parts = []
  recorder.ondataavailable = (event) => parts.push(event.data)
  recorder.start()
  await new Promise((resolve) => setTimeout(resolve, 7000))
  await new Promise((resolve) => { recorder.onstop = resolve; recorder.stop() })
  clearInterval(timer)
  audio.close()
  let text = ''
  for (const byte of new Uint8Array(await new Blob(parts).arrayBuffer())) text += String.fromCharCode(byte)
  return btoa(text)
})()`

// Notes what the engine reports, to compare the picture with.
const listen = `{
  const { set } = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage')
  Object.defineProperty(MessagePort.prototype, 'onmessage', { set(act) {
    set.call(this, function (event) {
      if (event.data?.position !== undefined) {
        globalThis.song = { ...event.data, at: performance.now() }
        // A loop goes back.
        if (globalThis.before > event.data.position + 1) globalThis.rounds = (globalThis.rounds ?? 0) + 1
        globalThis.before = event.data.position
      }
      return act.call(this, event)
    })
  } })
}`

const server = serve('dist').listen(0, '127.0.0.1')
await once(server, 'listening')
let page
try {
  page = await open('http://127.0.0.1:' + server.address().port, ['--autoplay-policy=no-user-gesture-required'])
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: listen })
  const film = () => page.run(`(() => {
    const box = document.querySelector('#film')
    const video = box?.querySelector('video')
    return box && {
      open: !box.hidden, missing: !box.querySelector('[data-missing]').hidden && box.querySelector('[data-missing]').textContent,
      ready: video.readyState > 1 && !video.seeking, time: video.currentTime, start: box.querySelector('[data-start]').value,
    }
  })()`)
  // How far the picture is from the song, in seconds.
  const apart = (offset) => page.run(`(() => {
    const video = document.querySelector('#film video')
    const time = song.position - ${offset} + (song.playing ? (performance.now() - song.at) / 1000 : 0)
    return video.seeking ? 9 : Math.abs(video.currentTime - time)
  })()`)
  const together = (what, offset = 0) => until(`the picture with the song ${what}`, async () => await apart(offset) < 0.15)
  const press = (name) => page.run(`document.querySelector('#film [data-${name}]').click()`)
  const command = async (name) => {
    await page.press('k', 2)
    await delay(200)
    await page.type(name)
    await delay(200)
    await page.press('Enter')
    await delay(300)
  }
  const ready = async () => {
    // A question that is on its way while the page reloads gets no answer.
    await until('the app', () => page.run(`!!document.querySelector('button[aria-label="Project menu"]')`).catch((error) => {
      if (!/navigated or closed|context was destroyed/.test(error.message)) throw error
    }))
    await delay(500)
  }

  await page.reload()
  await ready()
  const path = join(page.profile, 'Film.webm')
  await page.run(`globalThis.recorded = ''; ${record}.then((text) => { recorded = text }); 0`)
  await writeFile(path, Buffer.from(await until('a recorded video', () => page.run('recorded')), 'base64'))
  await page.drop(path, 440, 300)
  await until('the window with the video', async () => (await film())?.ready)
  assert.equal((await film()).start, '1.1.1')

  // It plays with the song, follows a click on the ruler, and goes round with the loop of four bars.
  await page.press(' ')
  await until('the song to play', () => page.run('globalThis.song?.playing'))
  await together('while it plays')
  await page.click(353, 90)
  await until('the song to jump', () => page.run('song.position > 5.5'))
  await together('after a jump')
  if (!(await page.run('song.playing'))) await page.press(' ')
  await command('Loop on or off')
  await until('a loop', () => page.run('globalThis.rounds > 0'))
  await together('after a loop')
  await page.press(' ')
  await until('the song to stop', () => page.run('!song.playing'))
  await together('when it stops')

  // Bar 2 is after 2 seconds, and after 4 at half the tempo.
  await page.run(`{ const field = document.querySelector('#film [data-start]'); field.focus(); field.value = '2.1.1'; field.dispatchEvent(new Event('change')); field.blur() }`)
  assert.equal((await film()).start, '2.1.1')
  await page.press('Home')
  await page.click(353, 90)
  await page.press(' ')
  await until('the song to play again', () => page.run('song.playing && song.position > 6'))
  await together('two seconds later', 2)
  await page.press(' ')
  await page.click(362, 20)
  await delay(200)
  await page.press('a', 2)
  await page.type('60')
  await page.press('Enter')
  await delay(300)
  await page.press(' ')
  await until('the song to play slowly', () => page.run('song.playing && song.position > 5 && song.position < 9'))
  await together('at another tempo', 4)
  await page.press(' ')

  await press('sound')
  await until('the sound on a track', () => page.run(`!!document.querySelector('[aria-label*="Film.webm"]')`))

  // It is there again after a reload, stays closed when closed, and the command shows it.
  await delay(3000)
  await page.reload()
  await ready()
  await until('the video after a reload', async () => (await film())?.ready)
  assert.equal((await film()).start, '2.1.1')
  await press('close')
  assert.equal((await film()).open, false)
  await command('Video')
  await until('the window again', async () => (await film()).open)

  // Without the file the song asks for it by name, and takes it back.
  await page.run(`new Promise((resolve, reject) => {
    const request = indexedDB.open('bloodline-videos')
    request.onsuccess = () => {
      const change = request.result.transaction('files', 'readwrite')
      change.objectStore('files').clear()
      change.oncomplete = resolve
      change.onerror = reject
    }
  })`)
  await page.reload()
  await ready()
  assert.match(await until('a word on the missing file', async () => (await film())?.missing), /Film\.webm/)
  await page.drop(path, 440, 500)
  await until('the video again', async () => (await film()).ready && !(await film()).missing)
  assert.equal((await film()).start, '2.1.1')

  await press('remove')
  await until('no video', async () => !(await film()).open)
  await page.press('z', 2)
  await until('the video after undo', async () => (await film()).open)

  assert.equal(await page.run('document.querySelector("#error").textContent'), '')
  assert.deepEqual(page.errors, [])
  console.log('The video follows the song, comes back after a reload and is asked for when it is missing')
} finally {
  await page?.close()
  server.close()
}
