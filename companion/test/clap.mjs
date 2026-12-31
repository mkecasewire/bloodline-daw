// CLAP plugins, built with TEST_PLUGIN=ON. On Linux it needs a screen with a window manager, and xdotool, because it presses the mouse:
// xvfb-run -a sh -c 'openbox & node companion/test/clap.mjs out/companion/BloodlineCompanion out/companion/RudeClap.clap [picture.png]'
// The same with WINE=wine in front, and the .exe, checks the Windows program. On Windows itself it leaves the window out, and on a Mac the plugin presses its own.
// `node --test` loads this file on every system, so without a program it does nothing.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { connectCompanion } from '../../web/companion.js'
import { clockIn, clockOf } from '../../web/plugin-clock.js'
import { codesOf, inTime } from './waiting.mjs'

const [exe, file, picture] = process.argv.slice(2)
const { WINE } = process.env
const kind = WINE ? 'windows' : { win32: 'windows', darwin: 'mac' }[process.platform]
const mouse = (...words) => execFileSync('xdotool', words.map(String), { encoding: 'utf8' }).trim()
if (exe && file) await (kind ? checkElsewhere() : check())

async function check() {
  // Else this would talk to the companion that somebody is using.
  assert.doesNotMatch(readFileSync('/proc/net/tcp', 'utf8'), /:BAC5 \S+ 0A/, 'a companion is running already')
  const home = mkdtempSync(join(tmpdir(), 'bloodline-clap-'))
  const more = join(home, 'more')
  install(join(home, '.clap'), more)
  const app = spawn(exe, ['--log'], { env: { ...process.env, HOME: home, XDG_DATA_HOME: home, CLAP_PATH: `/nowhere:${more}` }, stdio: ['ignore', 'pipe', 'inherit'] })
  try {
    await use(app)
  } finally {
    app.kill()
    await once(app, 'exit')
    rmSync(home, { recursive: true, force: true })
  }
}

/** Puts the plugins into one of the folders for them, and into another that only CLAP_PATH names. */
function install(folder, more) {
  mkdirSync(join(folder, 'Maker'), { recursive: true })
  mkdirSync(more, { recursive: true })
  cpSync(file, join(folder, 'Maker/Rude.clap'), { recursive: true })
  cpSync(file, join(more, 'Crash.clap'), { recursive: true })
  writeFileSync(join(folder, 'Broken.clap'), 'not a plugin')
}

/** Nothing is put into the real folders of a user: a Mac gets a made-up home folder, and Windows, which cannot, only a folder that CLAP_PATH names.
 *  Wine and GitHub's machines belong to nobody, so there the folder for one user is tried too. */
async function checkElsewhere() {
  const system = await import(`./${kind}.mjs`)
  const more = mkdtempSync(join(tmpdir(), 'bloodline-clap-'))
  const ours = kind === 'mac' || WINE || process.env.CI
  const claps = ours ? join(system.data, kind === 'windows' ? '../Programs/Common/CLAP' : '../../Audio/Plug-Ins/CLAP') : more
  const folder = join(claps, 'bloodline-check')
  process.env.CLAP_PATH = kind === 'windows' ? `C:\\nowhere;${WINE ? `Z:${more.replaceAll('/', '\\')}` : more}` : `/nowhere:${more}`
  // On a Mac this makes the home folder of the check anew, so the plugins come after it.
  const app = system.start(exe)
  try {
    install(folder, more)
    await use(app)
  } finally {
    await system.quit(exe)
    rmSync(folder, { recursive: true, force: true })
    rmSync(more, { recursive: true, force: true })
  }
}

async function use(app) {
  const step = (text) => console.log(`ok  ${text}`)
  const until = async (what) => {
    for (const end = Date.now() + 10_000; Date.now() < end; await pause(20)) {
      const found = await what()
      if (found) return found
    }
    throw new Error(`Waited too long: ${what}`)
  }
  const codes = codesOf(app.stdout)
  const events = []
  const Socket = class extends WebSocket {
    constructor(url) {
      super(url, { headers: { origin: 'http://localhost:4173' } })
    }
  }
  const companion = await until(() => connectCompanion({ Socket, onEvent: (event) => events.push(event) }))
  await companion.showCode()
  await companion.enterCode(await until(() => codes().at(-1)))

  // ---- The list
  if (kind) await companion.scan()
  const list = await until(async () => {
    const now = await companion.list()
    return !now.scanning && now
  })
  const found = Object.fromEntries(list.plugins.map((p) => [p.name, p]))
  assert.deepEqual(Object.keys(found).filter((name) => name.endsWith('CLAP')).sort(), ['Keys CLAP', 'Rude CLAP'])
  assert.deepEqual({ ...found['Rude CLAP'], id: '' }, { id: '', name: 'Rude CLAP', vendor: 'Bloodline', version: '1.0', kind: 'EQ', instrument: false })
  assert.equal(found['Keys CLAP'].instrument, true)
  // Songs keep this number, so it must never change. app/plugins.blood knows a CLAP plugin by its first eight letters.
  assert.equal(found['Rude CLAP'].id, '434C4150' + (await digest('bloodline.test.rude')))
  const failed = Object.fromEntries(list.failed.map(({ file, why }) => [file, why]))
  assert.match(failed['Crash.clap'], /crashed/)
  assert.match(failed['Broken.clap'], /^[^/\\]+$/, 'the page does not learn where a file is')
  step('CLAP plugins are found in their folders, and a file that crashes is only listed as failed')

  // ---- Sound and settings
  const N = 3000
  const place = { bpm: 120, beatsPerBar: 4 }
  const ones = new Float32Array(N).fill(1)
  const noise = Float32Array.from({ length: N }, () => Math.random() - 0.5)
  const near = (data, want, off = 1e-6) => {
    const at = data.findIndex((x, i) => !(Math.abs(x - want(i)) <= off))
    assert.equal(at, -1, `frame ${at}: ${data[at]}, not ${want(at)}`)
  }
  const play = (number, more = {}) => companion.process(number, { left: noise, right: noise, at: 0, ...place, ...more })
  const open = (name = 'Rude CLAP') => companion.open(found[name].id, 48000)
  const rude = await open()
  assert.deepEqual([rude.name, rude.latency, rude.side, rude.window, rude.outputs], ['Rude CLAP', 0, true, true, ['Main']])
  near((await play(rude.plugin)).left, (i) => noise[i])
  const settings = await companion.settingsOf(rude.plugin)
  assert.deepEqual(settings, [{ id: 1, name: 'Knob', value: 0.5 }, { id: 7, name: 'Mode', value: 0 }, { id: 2, name: 'Knob (More)', value: 0 }, { id: 3, name: 'Next', value: 0 }])
  assert.deepEqual(await companion.texts(rude.plugin, 1, [0, 0.25, 1]), ['0.00 times', '0.50 times', '2.00 times'])
  const lead = (points) => companion.process(rude.plugin, { left: ones, right: ones, at: 0, ...place, moves: points.map(([at, value, setting = 1]) => ({ at, setting, value })) })
  // Up to frame 1,300 in steps of at most 32 frames, then a jump at 2,000 on its exact frame. Unknown settings are left alone.
  const led = (await lead([[0, 0], [1300, 1], [1999, 1], [2000, 0.25], [0, 1, 77777], [0, 0.5, 9]])).left
  near(led.subarray(0, 1300), (i) => (2 * i) / 1300, 33 / 650)
  near(led.subarray(1300), (i) => (i < 700 ? 2 : 0.5))
  step('an effect sounds, and its settings follow lines')

  // ---- The state
  await lead([[0, 0.75], [0, 1, 2]])
  const state = await companion.state(rude.plugin)
  const again = await open()
  await companion.setState(again.plugin, state)
  assert.deepEqual(await companion.state(again.plugin), state)
  near((await play(again.plugin)).left, (i) => noise[i] * 1.5)
  assert.deepEqual((await companion.settingsOf(again.plugin)).map((s) => s.value), [0.75, 0, 1, 0])
  await pause(100)
  assert.equal(events.filter((e) => e.event === 'edit').length, 0, 'what the page itself did is no edit')
  await assert.rejects(companion.setState(again.plugin, new TextEncoder().encode('1 0 0 refuse')), /did not accept/)
  step('saved settings give a second copy the same sound')

  // ---- What the plugin says
  const say = async (word, name) => {
    const { plugin } = await open(name)
    await companion.setState(plugin, new TextEncoder().encode(`1 0 0 ${word}`))
    return plugin
  }
  const told = (event, plugin) => events.filter((e) => e.event === event && e.plugin === plugin)
  const edit = await say('edit')
  assert.deepEqual(await until(() => told('edit', edit)[0]), { event: 'edit', plugin: edit, count: 1, setting: 1, value: 0.25 })
  const half = await play(edit)
  assert.equal(half.count, 1)
  near(half.left, (i) => noise[i] / 2)
  const late = await say('late')
  assert.equal((await until(() => told('changed', late)[0])).latency, 64)
  await play(late)
  await companion.close(late)
  const reordered = await say('turned')
  const backwards = [[3, 'Next', 0], [2, 'Knob (More)', 0.5], [7, 'Mode', 0], [1, 'Knob', 0.5]]
  await until(async () => (await companion.settingsOf(reordered))[0].name === 'Next')
  await companion.process(reordered, { left: ones, right: ones, at: 0, ...place, moves: [{ at: 0, setting: 2, value: 0.5 }] })
  assert.deepEqual((await companion.settingsOf(reordered)).map((s) => [s.id, s.name, s.value]), backwards, 'a setting keeps its number when the plugin lists them in another order')
  await companion.close(reordered)
  step('a knob that it turns, a new delay and a new order of its settings reach the page')

  // ---- The second input, and the place in the song
  await companion.setState(again.plugin, new TextEncoder().encode('1 1 0'))
  const side = [ones.map((x) => x / 4), ones.map((x) => x / 2)]
  near((await play(again.plugin, { side })).left, (i) => noise[i])
  await companion.listen(again.plugin, true)
  const both = await play(again.plugin, { side })
  near(both.left, (i) => noise[i] - 0.25)
  near(both.right, (i) => noise[i] - 0.5)
  await companion.setState(again.plugin, new TextEncoder().encode('1 2 0'))
  // 120, and from beat 4 on 90 in three beats.
  const head = Array(20).fill(0)
  const words = [1, 1, 4, 90, 0, 4, 3]
  Object.assign(head, { 1: 120, 2: 4, 14: 1 + words.length })
  const song = clockOf(Float64Array.from([...head, ...words]))
  const at = 96000 - 1000
  const clock = await play(again.plugin, { at, moves: clockIn(song, at, N, 48000) })
  near(clock.left, (i) => (i < 1000 ? 0.12 : 0.09))
  near(clock.right.subarray(0, 1), () => 0.04 - 1000 / 24000 / 100)
  near(clock.right.subarray(1000, 1001), () => 0)
  step('it hears a second input, and knows the tempo and the bar')

  // ---- An instrument
  const keys = await open('Keys CLAP')
  assert.deepEqual(keys.outputs, ['Main', 'Second'])
  const silence = new Float32Array(N)
  const press = (notes, moves = [], pairs = 2) => companion.process(keys.plugin, { left: silence, right: silence, at: 0, ...place, notes, moves, pairs })
  const { outputs } = await press([{ at: 100, key: 64, velocity: 0.5 }, { at: 700, key: 32, velocity: 1 }, { at: 1500, key: 64, velocity: 0 }])
  const level = (i) => (i < 100 ? 0 : i < 700 ? 0.25 : i < 1500 ? 0.5 : 0.25)
  near(outputs[0][0], level)
  near(outputs[1][1], (i) => level(i) / 2)
  const [modulation, bend] = [2 ** 31 + 1, 2 ** 31 + 129]
  near((await press([], [{ at: 0, setting: modulation, value: 1 }, { at: 0, setting: bend, value: 0.5 }, { at: 999, setting: bend, value: 0.5 }, { at: 1000, setting: bend, value: 1 }], 1)).left, (i) => 1 + (i < 1000 ? 0.25 : 0.5), 1e-4)
  await companion.reset(keys.plugin)
  near((await press([], [{ at: 0, setting: modulation, value: 0 }], 1)).left, () => 0)
  step('an instrument plays notes on their exact frames, on two outputs, and follows the wheels')

  // ---- The window
  if (!kind || WINE) {
    await companion.show(rude.plugin)
    const window = await until(() => { try { return mouse('search', '--onlyvisible', '--name', '^Rude CLAP - Bloodline$').split('\n')[0] } catch { return false } })
    await pause(300)
    if (picture) execFileSync('import', ['-window', window, picture])
    mouse('mousemove', '--window', window, 105, 50, 'mousedown', 1)
    await until(() => told('edit', rude.plugin).length)
    mouse('mouseup', 1)
    await until(() => told('release', rude.plugin).length)
    const [touch, turned, release] = events.filter((e) => e.plugin === rude.plugin)
    assert.deepEqual([touch.event, turned.event, release.event], ['touch', 'edit', 'release'])
    assert.ok(touch.value === 0.75 && Math.abs(turned.value - 0.25) < 0.01 && release.value === turned.value && turned.setting === 1)
    near((await play(rude.plugin)).left, (i) => noise[i] * 2 * turned.value)
    await companion.hide(rude.plugin)
    await companion.show(rude.plugin)
    mouse('windowfocus', '--sync', window)
    mouse('key', 'alt+F4')
    await until(() => told('hidden', rude.plugin).length || told('gone', rude.plugin).length)
    assert.equal(told('gone', rude.plugin).length, 0)
    step('its window opens and closes, and a hand on its knob is told')
  } else if (kind === 'mac') {
    await companion.show(rude.plugin)
    await until(() => told('release', rude.plugin).length)
    const [turned] = told('edit', rude.plugin)
    assert.ok(turned.setting === 1 && Math.abs(turned.value - 0.25) < 0.01)
    near((await play(rude.plugin)).left, (i) => noise[i] * 2 * turned.value)
    await companion.hide(rude.plugin)
    step('its window opens and is drawn, and what its knob does there is told')
  }

  // ---- Crashes
  const crash = await say('crash')
  await assert.rejects(play(crash), /crashed/)
  await until(() => told('gone', crash).length)
  await assert.rejects(companion.state(await say('save')), /crashed/)
  // A system may hide the first of these from the companion. The second never answers, which looks the same.
  await Promise.all(['fault', 'stall'].map(async (word) => inTime(assert.rejects(companion.state(await say(word)), /crashed/), word)))
  const hang = await say('hang')
  const never = assert.rejects(play(hang), /closed/)
  await play(rude.plugin)
  await companion.close(hang)
  await never
  await play(rude.plugin)
  for (const one of [rude, again, keys]) await companion.close(one.plugin)
  await pause(500)
  assert.deepEqual(events.filter((e) => e.event === 'gone').length, 4, 'none crashes on the way out')
  companion.end()
  step('a plugin that crashes or hangs does not disturb the others')
}

async function digest(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return [...bytes.subarray(0, 12)].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()
}
