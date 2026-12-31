// Uses the window of the test plugin as a hand would. Needs a screen of its own with a window manager, xdotool, ImageMagick and weston, and XDG_RUNTIME_DIR, because it moves the mouse:
// xvfb-run -a sh -c 'openbox & node companion/test/linux_window.mjs out/companion/BloodlineCompanion [folder for pictures]'
// `node --test` loads this file on every system, so without a program it does nothing.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { connectCompanion } from '../../web/companion.js'

const [exe, pictures] = process.argv.slice(2)
if (exe && process.platform === 'linux') await check()

async function check() {
  if (pictures) mkdirSync(pictures, { recursive: true })
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const until = async (what, limit = 10_000) => {
    for (const end = Date.now() + limit; Date.now() < end; await pause(20)) {
      const found = await what()
      if (found) return found
    }
    throw new Error(`Waited too long: ${what}`)
  }
  const step = (text) => console.log(`ok  ${text}`)
  const run = (program, ...words) => execFileSync(program, words, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  const mouse = (...words) => run('xdotool', ...words.map(String))
  const Page = class extends WebSocket {
    constructor(url) {
      super(url, { headers: { origin: 'http://localhost:4173' } })
    }
  }
  const noise = Float32Array.from({ length: 512 }, () => Math.random() - 0.5)
  const events = []

  /** Starts the companion, pairs a page and opens the test plugin there. */
  async function begin(env) {
    const app = spawn(exe, ['--log'], { stdio: ['ignore', 'pipe', 'ignore'], env })
    process.on('exit', () => app.kill('SIGKILL'))
    let code
    app.stdout.on('data', (text) => (code = String(text).match(/code (\d{6})/)?.[1] ?? code))
    const page = await until(() => connectCompanion({ Socket: Page, onEvent: (event) => events.push(event) }))
    await page.showCode()
    await page.enterCode(await until(() => code))
    const list = await until(async () => (await page.list()).scanning === false && page.list())
    const rude = list.plugins.find((p) => p.name === 'Rude').id
    const plugin = await page.open(rude, 48000)
    const play = () => page.process(plugin.plugin, { left: noise, right: noise, at: 0, bpm: 120, beatsPerBar: 4 })
    return { app, page, rude, plugin, number: plugin.plugin, play }
  }

  // ---- On Wayland without its part for X11, the companion has a window and plugins have none
  const wayland = spawn('weston', ['--backend=headless-backend.so', '--socket=bloodline-check', '--idle-time=0'], { stdio: 'ignore' })
  process.on('exit', () => wayland.kill('SIGKILL'))
  await until(() => existsSync(join(process.env.XDG_RUNTIME_DIR, 'bloodline-check')))
  for (const env of [{ DISPLAY: '' }, { DISPLAY: ':4711' }]) {
    const { app, page, plugin, number, play } = await begin({ ...process.env, WAYLAND_DISPLAY: 'bloodline-check', ...env })
    assert.equal(plugin.window, false)
    await assert.rejects(page.show(number), /no window/)
    assert.ok((await play()).left.some((x) => x !== 0))
    page.end()
    app.kill('SIGKILL')
    await until(async () => !(await connectCompanion({ Socket: Page })))
  }
  wayland.kill()
  step('without X11 a plugin has no window, and its sound works')

  const { app, page, rude, plugin, number, play } = await begin(process.env)
  assert.equal(plugin.window, true)
  const told = (event) => events.filter((e) => e.plugin === number && e.event === event)
  // The frame of some window managers has the same title.
  const seen = () => {
    try {
      const all = mouse('search', '--onlyvisible', '--class', '^bloodline-companion$').split('\n')
      return all.filter((id) => mouse('getwindowname', id) === 'Rude - Bloodline').join('\n')
    } catch {
      return ''
    }
  }
  const sizeOf = (id) => mouse('getwindowgeometry', id).match(/(\d+)x(\d+)/).slice(1).map(Number).join('x')
  const inside = () => run('xwininfo', '-children', '-id', window).match(/ (\d+x\d+)\+0\+0 /)?.[1]
  const picture = (name) => pictures && run('import', '-window', 'root', join(pictures, `${name}.png`))
  /** Where the coloured bar ends, from 0 to 1. */
  const drawn = () => {
    const [width, height] = sizeOf(window).split('x').map(Number)
    const row = execFileSync('import', ['-window', window, '-crop', `${width}x1+0+${height - 10}`, '-depth', '8', 'rgb:-'])
    let end = 0
    while (end < width && row[end * 3] === 0x30 && row[end * 3 + 1] === 0xb0) end++
    return end / width
  }
  const close = (a, b) => Math.abs(a - b) < 0.01

  await page.show(number)
  const window = await until(seen)
  // The plugin asked for more while its window was made.
  await until(() => sizeOf(window) === '440x240' && inside() === '440x240')
  await until(() => close(drawn(), 0.5))
  picture('1-open')
  step('the window has the size that the plugin asked for, and shows its knob')

  // ---- The mouse and the page both turn the knob
  mouse('mousemove', '--window', window, 110, 120, 'mousedown', 1)
  for (let x = 120; x <= 330; x += 10) mouse('mousemove', '--window', window, x, 120)
  await until(() => told('edit').at(-1)?.value === 0.75)
  await page.follow(number, [{ setting: 1, value: 0.1 }])
  await pause(200)
  assert.ok(close(drawn(), 0.75), 'a knob that is held does not follow')
  mouse('mouseup', 1)
  await until(() => told('release').length)
  assert.deepEqual([told('touch').length, told('touch')[0].setting, told('edit')[0].value, told('release')[0].value], [1, 1, 0.25, 0.75])
  assert.ok(told('edit').length > 5)
  picture('2-dragged')
  await page.follow(number, [{ setting: 1, value: 0.1 }])
  await until(() => close(drawn(), 0.1))
  picture('3-followed')
  step(`dragging the knob is told (${told('edit').length} edits), and it follows the page`)

  // ---- Both sides change the size
  mouse('mousemove', '--window', window, 50, 50, 'click', 3)
  await until(() => sizeOf(window) === '600x300' && inside() === '600x300')
  picture('4-asked')
  mouse('windowsize', window, 473, 251)
  await until(() => sizeOf(window) === '460x240' && inside() === '460x240')
  mouse('windowsize', window, 90, 90)
  await until(() => sizeOf(window) === '300x200' && inside() === '300x200')
  // By its edge, as a person does it.
  const [x, y] = [...run('xwininfo', '-id', window).matchAll(/Absolute upper-left .:\s+(-?\d+)/g)].map((found) => Number(found[1]))
  const below = Number(run('xprop', '-id', window, '_NET_FRAME_EXTENTS').split(', ').at(-1))
  // Without a frame below, the edge can be held a little outside.
  const corner = [x + 299, y + 200 + (below >> 1 || 4)]
  mouse('mousemove', ...corner, 'mousedown', 1)
  for (let more = 10; more <= 130; more += 10) mouse('mousemove', corner[0] + more, corner[1] + more)
  picture('5-resizing')
  mouse('mouseup', 1)
  await until(() => sizeOf(window) === '420x320' && inside() === '420x320')
  picture('6-resized')
  await until(() => close(drawn(), 0.1))
  step('the size changes from both sides, to what the plugin allows')

  // ---- Closing and coming back
  mouse('key', 'alt+F4')
  await until(() => told('hidden').length === 1 && !seen())
  await play()
  await page.show(number)
  await until(() => seen() === window)
  assert.equal(sizeOf(window), '420x320')
  await until(() => close(drawn(), 0.1))
  assert.equal(told('hidden').length, 1)
  step('closing hides it and is told, and it comes back as it was')

  // ---- Two windows: the one that is shown comes to the front and has the keyboard
  const second = await page.open(rude, 48000)
  await page.show(second.plugin)
  const other = await until(() => seen().split('\n').find((id) => id && id !== window))
  for (const [id, one] of [[window, number], [other, second.plugin]]) {
    mouse('windowmove', id, 200, 200)
    await page.show(one)
    await until(() => run('xprop', '-root', '_NET_ACTIVE_WINDOW').endsWith(Number(id).toString(16)))
    // Beside the windows, or a window under the mouse would get the keys anyway.
    mouse('mousemove', 5, 5)
    const before = events.length
    mouse('key', 8)
    await until(() => events.slice(before).some((e) => e.plugin === one && e.event === 'edit' && e.value === 0.8))
  }
  picture('7-two')
  await page.close(second.plugin)
  await until(() => seen() === window)
  step('showing a window brings it to the front, with the keyboard')

  // ---- Nothing is left behind, and an idle window rests
  const allHelpers = () => readdirSync(`/proc/${app.pid}/task`).flatMap((task) => {
    // The thread may have ended since it was listed.
    try {
      return readFileSync(`/proc/${app.pid}/task/${task}/children`, 'utf8').trim().split(' ').filter(Boolean)
    } catch {
      return []
    }
  })
  const [helper] = await until(() => allHelpers().length === 1 && allHelpers())
  const open = (pid) => readdirSync(`/proc/${pid}/fd`).length
  const [before, inHelper] = [open(app.pid), open(helper)]
  for (let i = 0; i < 100; i++) {
    const { plugin: one } = await page.open(rude, 48000)
    for (const what of ['show', 'hide', 'show']) {
      await page[what](one)
      await page[what](number)
    }
    await page.close(one)
  }
  await until(() => allHelpers().length === 1 && open(app.pid) <= before)
  assert.equal(open(helper), inHelper)
  await until(() => seen() === window)
  const worked = () => readFileSync(`/proc/${helper}/stat`, 'utf8').split(') ')[1].split(' ').slice(11, 13).reduce((sum, x) => sum + Number(x), 0)
  const start = worked()
  await pause(2000)
  const busy = (worked() - start) / 2
  assert.ok(busy < 10, `an idle window takes ${busy}% of a processor`)
  step(`a hundred windows leave no process and no descriptor behind, and an idle one takes ${busy}% of a processor`)

  // ---- A window that hangs
  await page.follow(number, [{ setting: 2000, value: 1 }])
  await pause(300)
  await page.follow(number, [{ setting: 1, value: 0.3 }])
  for (let i = 0; i < 100; i++) assert.ok((await play()).left.some((x) => x !== 0))
  await pause(200)
  assert.ok(close(drawn(), 0.8), 'it does hang')
  await page.close(number)
  await until(() => !allHelpers().length)
  step('the sound goes on while the window hangs, and it can be closed')
  process.exit()
}
