// Catches an idea in the built app at the size of a phone, with a made-up microphone: records, adds a layer, shares
// the file, opens that at the size of a computer, and closes the page while it records.
// node tools/idea_check.mjs [folder]     needs Chrome or Chromium. Pictures go to out/idea-check/.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { serve } from './serve.mjs'
import { open } from './browser.mjs'

const out = 'out/idea-check'
await mkdir(out, { recursive: true })
const server = serve(process.argv[2] ?? 'dist')
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = `http://127.0.0.1:${server.address().port}/`

/** What the microphone hears: a tone with a little noise, as a WAV file. */
function voice(seconds, rate = 48000) {
  const size = seconds * rate * 2
  const file = Buffer.alloc(44 + size)
  file.write('RIFF', 0)
  file.writeUInt32LE(36 + size, 4)
  file.write('WAVEfmt ', 8)
  file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20)
  file.writeUInt16LE(1, 22)
  file.writeUInt32LE(rate, 24)
  file.writeUInt32LE(rate * 2, 28)
  file.writeUInt16LE(2, 32)
  file.writeUInt16LE(16, 34)
  file.write('data', 36)
  file.writeUInt32LE(size, 40)
  for (let i = 0; i < size / 2; i++) file.writeInt16LE(Math.round(6000 * Math.sin(i / 20) * (1 + Math.sin(i / 9000)) + (i * 7919) % 101), 44 + 2 * i)
  return file
}
const heard = resolve(out, 'voice.wav')
await writeFile(heard, voice(10))
const page = await open(url, [`--use-file-for-fake-audio-capture=${heard}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=document-user-activation-required'])

const labels = () => page.run('[...document.querySelectorAll("button, input")].map(e => e.ariaLabel || e.textContent.trim())')
async function until(what, probe, seconds = 30) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await delay(100)) {
    const found = await probe().catch(() => false)
    if (found) return found
  }
  await picture('failed')
  throw Error(`Expected ${what}. The page says “${await page.run('document.querySelector("#error").textContent')}” and has: ${(await labels()).join(' | ')}`)
}
const shows = (label) => until(`“${label}”`, async () => (await labels()).includes(label))
const clips = async () => (await labels()).filter((label) => /, audio clip on /.test(label))
const picture = async (name) => writeFile(join(out, `${name}.png`), await page.picture())
const size = (width, height, mobile) => page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile })

/** Taps a button with a finger, which is what lets the page play and share. */
async function tap(label) {
  await shows(label)
  const [x, y] = await page.run(`(() => { const r = [...document.querySelectorAll('button')].find(e => (e.ariaLabel || e.textContent.trim()) === ${JSON.stringify(label)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
  await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

const phone = async () => {
  await size(390, 844, true)
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: true })
}
const step = (text) => console.log(`✓ ${text}`)

try {
  // The share menu of a phone, which Chrome on a computer lacks.
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    navigator.canShare = ({ files }) => files.length > 0
    navigator.share = async ({ files }) => { if (!navigator.userActivation.isActive) throw new DOMException('', 'NotAllowedError'); globalThis.shared = files[0] }` })
  await phone()
  await page.reload()
  await shows('Record an idea')
  await picture('empty')

  await tap('Click off')
  for (let i = 0; i < 4; i++) { await tap(i ? (await labels()).find((label) => label.startsWith('Tap: ')) : 'Tap: 120 BPM'); await delay(300) }
  await tap('Record an idea')
  await shows('Stop recording')
  // A bar to count in comes first.
  await delay(5000)
  await picture('recording')
  await tap('Stop recording')
  await until('one recording', async () => (await clips()).length === 1)
  await picture('recorded')
  step('records an idea into a song of its own')

  await tap('Play (Space)')
  await shows('Pause (Space)')
  await tap('Pause (Space)')
  await tap('Record over it')
  await shows('Stop recording')
  await delay(4000)
  await tap('Stop recording')
  await until('two recordings', async () => (await clips()).length === 2)
  await picture('layer')
  step('records a layer over it')

  await tap('Name…')
  await until('the name field', () => page.run('document.activeElement.tagName !== "BODY"'))
  await picture('naming')
  await page.press('a', 2)
  await page.type('Bus tune')
  await tap('Done')
  await tap('Take it to the computer')
  const name = await until('a shared file', () => page.run('globalThis.shared?.name'))
  assert.equal(name, 'Bus tune.bloodline')
  step('gives the song file to the share menu')

  // The page closes in the middle of the next idea.
  await tap('Record an idea')
  await shows('Stop recording')
  assert.equal((await clips()).length, 0, 'the next idea has a song of its own')
  await delay(6000)
  const file = await page.run(`(async () => { const bytes = new Uint8Array(await shared.arrayBuffer()); let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(text) })()`)
  // Chrome answers only once the new page is there, and the old one may still be saving.
  page.reload().catch(() => {})
  const [back] = await until('the recording that was cut off', async () => (await clips()).length === 1 && clips())
  assert.match(back, /^Rescued recording/)
  assert(!(await labels()).includes('Mute Idea'), 'the empty track of the idea is gone')
  await picture('rescued')
  step('has the recording after the page was closed')

  await tap('Songs…')
  await delay(500)
  await picture('songs')
  await page.press('Escape')
  await tap('Delete…')
  await shows('Delete it')
  await picture('delete')
  await tap('Delete it')
  await until('an empty song', async () => (await clips()).length === 0 && (await labels()).includes('Load the demo song'))
  step('deletes an idea')

  await size(740, 360, true)
  await delay(500)
  await picture('side')

  const path = join(page.profile, name)
  await writeFile(path, Buffer.from(file, 'base64'))
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await size(1440, 900, false)
  await shows('Import audio')
  await page.drop(path, 700, 400)
  await until('both recordings on the computer', async () => (await clips()).length === 2)
  await delay(500)
  await picture('computer')
  step('opens the shared file at the size of a computer')
  assert.deepEqual(page.errors, [])
} finally {
  await page.close()
  server.close()
}
