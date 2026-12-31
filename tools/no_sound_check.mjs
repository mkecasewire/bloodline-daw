// Presses Play in the built app on a computer without a sound output, and reads what the app says.
// node tools/no_sound_check.mjs [folder]     needs Chrome or Chromium; with BLOODLINE_BROWSER=firefox, Firefox and
// geckodriver. If PulseAudio is installed but not running, an output is then plugged in and the sound must start.
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { CLICK, NONE } from '../web/no-sound.js'
import { serve } from './serve.mjs'

const firefox = process.env.BLOODLINE_BROWSER === 'firefox'
const { open } = await import(firefox ? './firefox.mjs' : './browser.mjs')
const server = serve(process.argv[2] ?? 'dist')
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port + '/'
const run = (command) => execSync(command, { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', timeout: 20_000 })

/** Opens the app in a browser that asks for a click before any sound, or not. */
async function check(name, asks, act) {
  const page = await open(url, asks ? ['--autoplay-policy=document-user-activation-required'] : ['--autoplay-policy=no-user-gesture-required'],
    { 'media.autoplay.default': asks ? 1 : 0, 'media.navigator.streams.fake': false })
  const said = () => page.run('document.querySelector("#error").textContent')
  const until = async (expected, probe) => {
    for (const end = Date.now() + 20_000; Date.now() < end; await delay(100)) if (await probe().catch(() => false)) return
    throw Error(`${name}: expected ${expected}. The page says: “${await said()}”`)
  }
  const says = (text) => until(`“${text}”`, async () => await said() === text)
  const control = (label) => `[...document.querySelectorAll('button')].find(e => (e.ariaLabel || e.textContent.trim()) === ${JSON.stringify(label)})`
  try {
    await until('the app', () => page.run(`!!${control('Play (Space)')}`))
    assert.equal(await said(), '', name)
    await act({ page, says, until, control })
    console.log('✓ ' + name)
  } finally {
    await page.close()
  }
}

// The page paints "Sound on", so its text cannot be read there. The sound server knows whether Firefox plays.
const streams = async () => run('pactl list short sink-inputs').trim()

let pulse = false
try { run('pulseaudio --version'); pulse = firefox } catch {}
const START = 'pulseaudio -n --daemonize --exit-idle-time=-1 -L module-native-protocol-unix'
try {
  if (pulse) {
    // A sound server that has no output yet.
    run(START)
    assert.equal(run('pactl list short sinks').trim(), '', 'PulseAudio already has an output')
  }
  await check('a page without a click', true, async ({ page, says, control }) => {
    // A click made by a script is none for the browser.
    await page.run(`(${control('Play (Space)')}.click(), 1)`)
    await says(NONE)
  })
  for (const asks of [true, false]) {
    await check(`no output, in a browser that ${asks ? 'asks for a click' : 'allows sound'}`, asks, async ({ page, says, until }) => {
      await page.click(700, 300)
      await page.press(' ')
      await says(NONE)
      if (!pulse) return
      const sink = run('pactl load-module module-null-sink sink_name=phones').trim()
      const start = Date.now()
      try {
        await says('')
        await until('a stream to the output', streams)
        console.log(`  the sound came ${((Date.now() - start) / 1000).toFixed(1)} s after the output`)
      } finally {
        run(`pactl unload-module ${sink}`)
      }
    })
  }
  if (pulse) {
    run('pactl load-module module-null-sink sink_name=phones')
    await check('an output but no click', true, async ({ page, says, until, control }) => {
      await page.run(`(${control('Play (Space)')}.click(), 1)`)
      await says(CLICK)
      await page.click(700, 300)
      await says('')
      await until('a stream to the output', streams)
    })
  }
} finally {
  if (pulse) try { run('pulseaudio --kill') } catch {}
  server.close()
}
