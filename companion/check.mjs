// Drives a built companion from the outside. Needs Node 22, and plugins that are installed where the system looks for them.
// Usage: node companion/check.mjs <program> [plugin name]
// What differs between systems is in test/. WINE names the program that runs a Windows program elsewhere. It pairs a page of its own and leaves that pairing behind.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { tmpdir } from 'node:os'
import installed from '../desktop/companion.cjs'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { dirname, join } from 'node:path'
import { connectCompanion } from '../web/companion.js'
import { CLOCK, clockIn, clockOf } from '../web/plugin-clock.js'
import { checkDriver } from './test/driver.mjs'
import { codesOf, inTime } from './test/waiting.mjs'

const [exe, wanted = 'Rude'] = process.argv.slice(2)
const system = await import(`./test/${process.env.WINE ? 'windows' : ({ win32: 'windows', darwin: 'mac' }[process.platform] ?? 'linux')}.mjs`)
assert.ok(system.start, 'the companion cannot be checked on this system yet')
// As on a computer where no page has asked for Live sets or folders yet.
if (wanted !== '--app') for (const kept of ['sets.txt', 'folders.txt', 'inputs.txt']) rmSync(join(system.data, kept), { force: true })
const app = system.start(exe)
process.on('exit', () => app.kill())
const codes = codesOf(app.stdout)
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (what, limit = 40_000) => {
  for (const end = Date.now() + limit; Date.now() < end; await pause(50)) {
    const found = await what()
    if (found) return found
  }
  throw new Error(`Waited too long: ${what}`)
}
const step = (text) => console.log(`ok  ${text}`)

const from = (origin) =>
  class extends WebSocket {
    constructor(url) {
      super(url, { headers: { origin } })
    }
  }
const page = from('http://localhost:4173')
const events = []
const onEvent = (event) => events.push(event)

const raw = (head) =>
  new Promise((resolve) => {
    let text = ''
    const socket = connect(47813, '127.0.0.1', () => socket.write(head))
    socket.on('data', (part) => (text += part)).on('close', () => resolve(text)).on('error', () => resolve(text))
    setTimeout(() => socket.destroy(), 1500)
  })
const upgrade = (more) => `GET / HTTP/1.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n${more}\r\n\r\n`

// ---- Who may connect
await until(() => connectCompanion({ Socket: page }).then((c) => c && (c.end(), true)))
// Run just the installed handshake and lifetime checks with "node companion/check.mjs <program> --app".
if (wanted === '--app') {
  const folder = mkdtempSync(join(tmpdir(), 'bloodline-inside-'))
  const desktop = Object.assign(new EventEmitter(), { getPath: () => folder })
  const start = (program, args, options) => {
    if (process.env.WINE) args[1] = 'Z:' + args[1]
    const child = process.env.WINE ? spawn(process.env.WINE, [program, ...args], options) : spawn(program, args, options)
    children.push(child)
    return child
  }
  const children = []
  process.env.BLOODLINE_COMPANION = exe
  let ask
  const html = 'connect-src ws://127.0.0.1:47813; 47813'
  const serve = installed(desktop, (name, work) => { assert.equal(name, 'companion'); ask = work },
    () => new Response(html), () => ({ send: name => desktop.emit(name) }), start)
  try {
    const { url, key } = await ask()
    assert.equal(readFileSync(join(folder, 'companion', 'inputs.txt'), 'utf8'), 'yes')
    assert.notEqual(url, 'ws://127.0.0.1:47813/')
    assert.equal(await (await serve({ url: 'bloodline://app/' })).text(), 'connect-src ' + url.slice(0, -1) + '; 47813')
    const Socket = from('bloodline://app')
    assert.equal(await connectCompanion({ Socket, key }), null)
    assert.equal(await connectCompanion({ Socket: page, url, key }), null)
    assert.equal(await connectCompanion({ Socket, url, key: '0'.repeat(64) }), null)
    const first = await connectCompanion({ Socket, url, key })
    assert.ok(first.paired)
    assert.ok(Array.isArray((await first.list()).plugins))
    const changed = once(desktop, 'companion-changed')
    children[0].kill()
    await changed
    const next = await ask()
    assert.equal(next.url, url)
    assert.notEqual(next.key, key)
    assert.ok((await connectCompanion({ Socket, ...next })).paired)
    if (system.helpers) await pause(80) // Let the scanner start a helper, if it has work.
    const helpers = system.helpers?.(children[1].pid) ?? []
    const stopped = once(children[1], 'exit')
    desktop.emit('will-quit')
    await inTime(stopped, 'closing input ends the installed companion')
    if (helpers.length) {
      await until(() => helpers.every(system.ended))
      step('closing input also ended the plugin helpers')
    }
    assert.equal(children.length, 2)
    assert.ok(await connectCompanion({ Socket: page }))
    step('desktop and browser companions run together, enforce separate origins and keys, restart once and end on EOF')
  } finally {
    for (const child of children) child.kill()
    rmSync(folder, { recursive: true, force: true })
  }
  process.exit()
}

for (const origin of ['http://evil.test', 'https://localhost', 'http://localhost.evil.test', 'http://localhost:80.evil.test', 'null',
  'http://mkecasewire.github.io', 'https://mkecasewire.github.io:444', 'https://mkecasewire.github.io.evil.test', 'https://evil.github.io'])
  assert.equal(await connectCompanion({ Socket: from(origin) }), null, origin)
const website = await connectCompanion({ Socket: from('https://mkecasewire.github.io') })
assert.equal(website.paired, false)
website.end()
const host = 'Host: 127.0.0.1:47813'
const origin = 'Origin: http://localhost:4173'
const [good, noOrigin, wrongHost, twoOrigins] = await Promise.all(
  [`${host}\r\n${origin}`, host, `Host: evil.test:47813\r\n${origin}`, `${host}\r\n${origin}\r\nOrigin: http://evil.test`].map((h) => raw(upgrade(h))),
)
assert.match(good, /^HTTP\/1.1 101[^]*s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=/)
for (const answer of [noOrigin, wrongHost, twoOrigins]) assert.match(answer, /^HTTP\/1.1 403/)
step('only pages of Bloodline are answered')

// ---- Pairing
let companion = await connectCompanion({ Socket: page, onEvent })
assert.equal(companion.paired, false)
for (const refused of [companion.list(), companion.scan(), companion.open('x', 48000), companion.state(1)]) await assert.rejects(refused, /not paired/)
await assert.rejects(companion.enterCode('000000'), /not right/)
await companion.showCode()
const code = await until(() => codes().at(-1))
await assert.rejects(companion.enterCode(code === '123456' ? '654321' : '123456'), /not right/)
const other = await connectCompanion({ Socket: page })
await assert.rejects(other.enterCode(code), /not right/, 'a code belongs to one page')
other.end()
const key = await companion.enterCode(code)
await assert.rejects(companion.enterCode(code), /not right/, 'a code works once')
companion.end()
companion = await connectCompanion({ Socket: page, key, onEvent })
assert.equal(companion.paired, true)
const elsewhere = await connectCompanion({ Socket: from('http://localhost:9999'), key })
assert.equal(elsewhere.paired, false)
elsewhere.end()
step('pairing gives a key that works for one address only')

// ---- A part that a system does not have yet is left out: its file in test/ has no name for it. Everything about files needs `files`, and the start by address needs `visit`.
if (system.files) {
  // ---- Audio files that a song names. The companion knows `folder` as `shown`.
  const [folder, shown] = system.files
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(join(folder, 'Ünï  ᴄʟᴀᴘ'), { recursive: true })
  const wave = Buffer.alloc(700_001, 'abcdefg')
  wave.write('RIFF    WAVE')
  const audioPath = `${shown}/Ünï  ᴄʟᴀᴘ/{kick} 1.WAV`
  for (const [name, data] of [['Ünï  ᴄʟᴀᴘ/{kick} 1.WAV', wave], ['secret.txt', wave], ['secret.wav', Buffer.from('a password, not audio')], ['small.wav', Buffer.from('RIFF')]]) writeFileSync(join(folder, name), data)
  const kick = await companion.file(audioPath)
  assert.deepEqual([kick.name, kick.size], ['{kick} 1.WAV', wave.length])
  assert.ok(wave.equals(Buffer.from(await kick.arrayBuffer())))
  assert.equal((await companion.file(system.moved(audioPath))).size, wave.length, 'the drive has another letter now')
  const refusals = new Set()
  for (const path of [`${shown}/secret.txt`, `${shown}/secret.wav`, `${shown}/small.wav`, `${shown}/no.wav`, shown, `${shown}/Ünï  ᴄʟᴀᴘ/../Ünï  ᴄʟᴀᴘ/{kick} 1.WAV`,
    ...system.wrong(audioPath), '', 'x'.repeat(9000)])
    await companion.file(path).then(() => assert.fail(`${path} was read`), (error) => refusals.add(error.message))
  assert.deepEqual([...refusals], ['There is no such audio file on this computer'])
  const stranger = await connectCompanion({ Socket: page })
  await assert.rejects(stranger.file(audioPath), /not paired/)
  stranger.end()
  rmSync(folder, { recursive: true })
  step('audio files are read by their path, and nothing else is')

  // ---- Live sets
  const [setsFolder, setsShown] = system.sets
  const setPath = `${setsShown}/Söng Project/Söng {1}.als`
  const set = Buffer.concat([Buffer.from([0x1f, 0x8b]), Buffer.alloc(300_000, 'x')])
  rmSync(setsFolder, { recursive: true, force: true })
  for (const inside of ['Söng Project', 'AppData']) mkdirSync(join(setsFolder, inside), { recursive: true })
  for (const name of ['Söng Project/Söng {1}.als', 'Söng Project/notes.txt', 'AppData/Hidden.als']) writeFileSync(join(setsFolder, name), set)
  writeFileSync(join(setsFolder, 'fake.als'), 'a password, not a set')
  // The music folder comes first, however deep a set is in there, and then what lies high on a drive before what lies deep.
  const musicFolder = join(system.music, 'bloodline-check')
  const [inMusic, high, deep] = ['bloodline-check/1/2/3/4/5/Music.als', 'high.als', '0/1/2/3/4/5/6/deep.als']
  rmSync(musicFolder, { recursive: true, force: true })
  for (const path of [join(musicFolder, '..', inMusic), join(setsFolder, high), join(setsFolder, deep)]) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, set)
  }
  assert.ok(companion.sets)
  const press = (what) => system.press(exe, what)
  const refused = /may not look for sets/
  const nobody = () => assert.fail('nothing may be listed')
  let asked = 0
  await assert.rejects(companion.file(setPath), /no such audio file/, 'before the user was asked')
  const stranger2 = await connectCompanion({ Socket: page })
  await assert.rejects(stranger2.findSets(nobody), /not paired/)
  stranger2.end()
  const [answer] = await Promise.allSettled([companion.findSets(nobody, () => asked++), press('no')])
  assert.match(answer.reason?.message, refused)
  assert.equal(asked, 1)
  await assert.rejects(companion.findSets(nobody, () => asked++), refused)
  assert.equal(asked, 1, 'a page cannot go on asking')
  await assert.rejects(companion.file(setPath), /no such audio file/, 'after a no')
  step('Live sets are neither listed nor read until the user allows it')
  await press('tick')
  const sets = []
  const started = Date.now()
  const search = companion.findSets((files) => sets.push(...files))
  const at = (end) => sets.findIndex((one) => one.path.endsWith(`/${end}`))
  await until(() => sets.some((one) => one.path === setPath) && [inMusic, high, 'fake.als'].every((end) => at(end) >= 0), 240_000)
  const seconds = ((Date.now() - started) / 1000).toFixed(1)
  await companion.stopSets()
  await search
  assert.ok(at(inMusic) < at(high) && (at(deep) < 0 || at(high) < at(deep)), 'likely places come first')
  assert.equal(new Set(sets.map((one) => one.path)).size, sets.length, 'nothing is listed twice')
  const mine = sets.filter((one) => one.path.startsWith(setsShown) && !one.path.endsWith(deep))
  assert.deepEqual(mine.map((one) => one.path).sort(), [setPath, `${setsShown}/fake.als`, `${setsShown}/${high}`].sort())
  const first = mine.find((one) => one.path === setPath)
  assert.equal(first.size, set.length)
  assert.ok(Math.abs(first.time - Date.now()) < 600_000)
  assert.ok(set.equals(Buffer.from(await (await companion.file(setPath)).arrayBuffer())))
  await assert.rejects(companion.file(`${setsShown}/fake.als`), /no such audio file/)
  await press('tick')
  await assert.rejects(companion.file(setPath), /no such audio file/, 'switched off again')
  await assert.rejects(companion.findSets(nobody), refused)
  rmSync(setsFolder, { recursive: true })
  rmSync(musicFolder, { recursive: true })
  step(`Live sets are found in ${seconds} s, likely places first, nothing else is listed, and it can be switched off again`)

  // ---- Folders of sounds that the user chooses
  const [near, nearShown] = [`${folder}-packs`, `${shown}-packs`]
  rmSync(near, { recursive: true, force: true })
  mkdirSync(join(near, 'Packs/Ünï (1)/Deep'), { recursive: true })
  mkdirSync(join(near, 'Packs 2'))
  for (const name of ['Packs/Ünï (1)/Deep/{kick}  1.WAV', 'Packs/loose.wav', 'Packs/notes.txt', 'Packs/fake.wav', 'Packs 2/other.wav', 'outside.wav']) writeFileSync(join(near, name), name.includes('fake') ? 'a password, not audio' : wave)
  // Links lead out of the folder: one to a file and one to a folder. Windows makes the first for administrators only.
  const links = []
  for (const [to, name, kind] of [['outside.wav', 'link.wav', 'file'], ['Packs 2', 'linked', 'junction']]) {
    try {
      symlinkSync(join(near, to), join(near, 'Packs', name), kind)
      links.push(name === 'linked' ? 'linked/other.wav' : name)
    } catch (error) {
      console.log(`    no link was made: ${error.code}`)
    }
  }
  assert.ok(companion.folders)
  const stranger3 = await connectCompanion({ Socket: page })
  await assert.rejects(stranger3.chooseFolder(), /not paired/)
  stranger3.end()
  const [nothing, second2] = await Promise.all([companion.chooseFolder(), assert.rejects(companion.chooseFolder(), /already asking/), press('cancel')])
  assert.deepEqual([nothing, second2], [undefined, undefined])
  const [packs] = await Promise.all([companion.chooseFolder(), press(system.native(`${nearShown}/Packs`))])
  assert.equal(packs.name, 'Packs')
  assert.match(packs.id, /^[0-9a-f]{32}$/)
  const listed = []
  await companion.samples(packs.id, (paths) => listed.push(...paths))
  assert.deepEqual(listed.filter((path) => path !== 'link.wav').sort(), ['fake.wav', 'loose.wav', 'Ünï (1)/Deep/{kick}  1.WAV'])
  const buried = await companion.sample(packs.id, 'Ünï (1)/Deep/{kick}  1.WAV')
  assert.ok(wave.equals(Buffer.from(await buried.arrayBuffer())))
  const noes = new Set()
  for (const path of ['../outside.wav', '../Packs 2/other.wav', 'Ünï (1)/../loose.wav', `${nearShown}/outside.wav`, '/outside.wav', '//127.0.0.1/c$/x.wav', 'notes.txt', 'fake.wav', 'none.wav', '', ...links])
    await companion.sample(packs.id, path).then(() => assert.fail(`${path} was read`), (error) => noes.add(error.message))
  await companion.sample('0'.repeat(32), 'loose.wav').catch((error) => noes.add(error.message))
  assert.deepEqual([...noes], ['There is no such audio file on this computer'])
  await press('take')
  await until(() => companion.sample(packs.id, 'loose.wav').then(() => false, () => true))
  await assert.rejects(buried.arrayBuffer(), /no such audio file/, 'also in the middle of a file')
  await assert.rejects(companion.samples(packs.id, nobody), /Choose this folder again/)
  rmSync(near, { recursive: true })
  step(`a chosen folder is listed and read, nothing beside it is (links tried: ${links.length}), and it can be taken back`)
}

// ---- Plugins
const list = await until(async () => {
  const now = await companion.list()
  return !now.scanning && now
})
console.log(`    ${list.plugins.length} plugins, failed: ${JSON.stringify(list.failed)}`)
// Files that are not plugins, or crash when opened, may lie next to the program.
for (const { file, why } of list.failed) assert.ok(file.endsWith('.vst3') && why.length > 5)
const found = list.plugins.find((p) => p.name === wanted)
assert.ok(found, `${wanted} is not among ${list.plugins.map((p) => p.name).join(', ')}`)
await assert.rejects(companion.open('C:\\Windows\\evil.vst3', 48000), /not on this computer/)
await assert.rejects(companion.open(found.id, 1), /sample rate/)
const plugin = await companion.open(found.id, 48000)
console.log(`    ${JSON.stringify(plugin)}`)
const N = 65536
const noise = Float32Array.from({ length: N }, () => Math.random() - 0.5)
const place = { bpm: 120, beatsPerBar: 4 }
const near = (data, want) => assert.ok(data.every((x, i) => Math.abs(x - want(i)) < 1e-5), `${data.findIndex((x, i) => Math.abs(x - want(i)) >= 1e-5)}`)
const play = (number, at = 0, left = noise) => companion.process(number, { left, right: left, at, ...place })
const out = await play(plugin.plugin)
assert.equal(out.left.length, N)
assert.ok(out.left.every(Number.isFinite) && out.left.some((x) => x !== 0))
await assert.rejects(play(plugin.plugin, NaN), /not right/)
await assert.rejects(play(plugin.plugin, 0, new Float32Array(N + 1)), /not right/)
await assert.rejects(play(99999), /not open/)
step('a plugin opens and processes audio, and wrong audio is refused')

const state = await companion.state(plugin.plugin)
const second = await companion.open(found.id, 48000)
await companion.setState(second.plugin, state)
assert.deepEqual(await companion.state(second.plugin), state)
await companion.reset(plugin.plugin)
await companion.reset(second.plugin)
const [one, two] = [await play(plugin.plugin), await play(second.plugin)]
assert.deepEqual(one.left, two.left)
step(`settings (${state.length} bytes) give a second copy the same sound`)

if (plugin.window) {
  await companion.show(plugin.plugin)
  await companion.hide(plugin.plugin)
  await companion.show(plugin.plugin)
  step('its window opens')
}

const began = performance.now()
const total = Math.ceil((300 * 48000) / N)
for (let sent = 0; sent < total; sent += 8) await Promise.all(Array.from({ length: 8 }, (_, i) => play(plugin.plugin, (sent + i) * N)))
step(`five minutes of stereo in ${Math.round(performance.now() - began)} ms`)
const trips = []
for (let i = 0; i < 200; i++) {
  const t = performance.now()
  await play(plugin.plugin, i * 512, noise.subarray(0, 512))
  trips.push(performance.now() - t)
}
step(`a block of 512 frames there and back in ${trips.sort((a, b) => a - b)[100].toFixed(2)} ms, at worst ${trips.at(-1).toFixed(2)} ms`)

const crowd = await Promise.allSettled(Array.from({ length: 200 }, () => play(plugin.plugin)))
assert.ok(crowd.some((r) => r.status === 'fulfilled'))
assert.ok(crowd.every((r) => r.status === 'fulfilled' || /busy/.test(r.reason.message)))
await play(plugin.plugin)
step('too much audio at once is refused, and the plugin goes on')

// The plugin made for tests crashes, hangs or turns its own knob when its settings say so.
const rude = list.plugins.find((p) => p.name === 'Rude')
if (rude) {
  const say = async (word) => {
    const { plugin: number } = await companion.open(rude.id, 48000)
    await companion.setState(number, new TextEncoder().encode(word))
    return number
  }
  const edits = await say('edit')
  await until(() => events.some((e) => e.event === 'edit' && e.plugin === edits && e.count === 1))
  assert.equal((await play(edits)).count, 1)
  const crash = await say('crash')
  await assert.rejects(play(crash), /crashed/)
  await until(() => events.some((e) => e.event === 'gone' && e.plugin === crash))
  await assert.rejects(say('load'), /crashed/)
  await assert.rejects(companion.state(await say('save')), /crashed/)
  // A system may hide the first of these from the companion. The second never answers, which looks the same.
  await Promise.all(['fault', 'stall'].map(async (word) => inTime(assert.rejects(companion.state(await say(word)), /crashed/), word)))
  const window = await say('window')
  await until(() => events.some(e => e.event === 'gone' && e.plugin === window))
  const silent = await say('silent')
  assert.ok((await play(silent)).left.every(x => x === 0))
  await companion.close(silent)
  const nan = await say('nan')
  assert.ok((await play(nan)).left.every(x => x === 0))
  await companion.close(nan)
  // Samplers may load for long. Only audio has to answer soon.
  const slow = await say('load10')
  await play(slow)
  await companion.close(slow)
  await assert.rejects(play(await say('hang10')), /crashed/)
  const hang = await say('hang')
  const never = assert.rejects(play(hang), /closed/)
  await play(plugin.plugin)
  await companion.close(hang)
  await never
  await play(plugin.plugin)
  step('a plugin that crashes or hangs does not disturb the others')
}

// Meters that are slow to draw must leave a plugin time for everything else in its window. It is left out where a system shows no windows yet.
const metered = rude && (await companion.open(rude.id, 48000))
if (metered && !metered.window) await companion.close(metered.plugin)
if (metered?.window) {
  const number = metered.plugin
  await companion.setState(number, new TextEncoder().encode('meters'))
  await companion.show(number)
  const turns = () => events.filter((e) => e.event === 'edit' && e.plugin === number).length
  const [before, end] = [turns(), Date.now() + 2000]
  for (let at = 0; Date.now() < end; at += 256, await pause(4)) await play(number, at, noise.subarray(0, 256))
  const during = turns() - before
  assert.ok(during >= 15, `its window moved ${during} times in two seconds`)
  const settings = await companion.settingsOf(number)
  assert.equal(settings[3].value, 0, 'the sound was not interrupted')
  const shown = Math.round(settings[4].value * 1000)
  // Its window moves by a timer of 30 ms. A computer that cannot keep up with that draws fewer meters too, and the two timers do not keep
  // in step then: GitHub's Mac drew 22 for 26 moves. Meters that are asked for too seldom come to a third.
  assert.ok(shown >= Math.min(50, 0.7 * during), `it was told its meters only ${shown} times in two seconds, while its window moved ${during} times`)
  await companion.close(number)
  step(`a window with slow meters moves while sound runs (${during} times in two seconds, meters ${shown} times)`)
}

// The knob of the same plugin multiplies the sound, so a test can work out what a lane does.
if (rude && companion.settings) {
  const { plugin: number } = await companion.open(rude.id, 48000)
  const settings = await companion.settingsOf(number)
  assert.equal(settings.length, 2000)
  assert.deepEqual([settings[0], settings[1999].name], [{ id: 1, name: 'Knob', value: 0.5 }, 'More 2000'])
  const texts = await companion.texts(number, 1, [0, 0.25, 1])
  assert.ok(texts.length === 3 && Number(texts[1]) === 0.25, texts.join())
  const ones = new Float32Array(3000).fill(1)
  const lead = (points, at = 0) => companion.process(number, { left: ones, right: ones, at, ...place, moves: points.map(([frame, value, setting = 1]) => ({ at: frame, setting, value })) })
  // Up to frame 1,300, down with a jump at 2,000, and level from 2,500 on. An unknown setting is left alone.
  const course = (i) => (i <= 1300 ? i / 1300 : i < 2000 ? 1 - (i - 1300) / 1398 : i < 2500 ? 0.8 - (i - 2000) / 1000 : 0.3)
  const { left } = await lead([[0, 0], [1300, 1], [1999, 0.5], [2000, 0.8], [2500, 0.3], [2999, 0.3], [0, 1, 77777], [0, 0.5, 5]])
  near(left, course)
  near((await lead([])).left, () => 0.3)
  // From another place, and with a constant that the plugin may have lost.
  await companion.reset(number)
  near((await lead([[0, 0.75]], 9999)).left, () => 0.75)
  await companion.setState(number, new TextEncoder().encode('polite'))
  near((await lead([[0, 0.75]])).left, () => 0.75)
  await companion.setState(number, new TextEncoder().encode('edit'))
  await until(() => events.some((e) => e.event === 'edit' && e.plugin === number && e.setting === 1))
  near((await lead([[0, 0.75]])).left, () => 0.75)
  for (const wrong of [[[3000, 1]], [[0, 1.5]], [[0, NaN]], [[5, 1], [5, 0]]]) await assert.rejects(lead(wrong), /not right/)
  await companion.close(number)
  step('settings are listed by name and follow lines exactly')

  // A hand on the knob in the window, which `follow` leaves alone until it lets go.
  assert.ok(companion.hands)
  const { plugin: hand } = await companion.open(rude.id, 48000)
  const say = (word) => companion.setState(hand, new TextEncoder().encode(word))
  const told = (event) => events.filter((e) => e.plugin === hand && e.event === event)
  const knobs = async () => (await companion.settingsOf(hand)).slice(0, 2).map((x) => x.value)
  await companion.follow(hand, [{ setting: 1, value: 0.25 }, { setting: 2, value: 0.75 }, { setting: 77777, value: 1 }])
  await until(async () => (await knobs()).join() === '0.25,0.75')
  // Showing a lane does not change the sound.
  near((await companion.process(hand, { left: ones, right: ones, at: 0, ...place })).left, () => 0.5)
  await say('touch')
  const [edit] = await until(() => told('edit').length && told('edit'))
  assert.deepEqual(told('touch'), [{ event: 'touch', plugin: hand, setting: 1, value: 0.25 }])
  assert.deepEqual([edit.setting, edit.value], [1, 0.9])
  await companion.follow(hand, [{ setting: 1, value: 0.1 }, { setting: 2, value: 0.3 }])
  await until(async () => (await knobs()).join() === '0.9,0.3')
  await say('polite')
  await until(() => told('release').length === 1)
  await companion.follow(hand, [{ setting: 1, value: 0.1 }])
  await until(async () => (await knobs()).join() === '0.1,0.3')
  assert.equal(told('edit').length, 1)
  // A plugin whose sound hears its window gets its lane again after that.
  await say('shared')
  const level = () => companion.process(hand, { left: ones, right: ones, at: 0, ...place, moves: [{ at: 0, setting: 1, value: 0.75 }] })
  near((await level()).left, () => 0.75)
  await companion.follow(hand, [{ setting: 1, value: 0.2 }])
  await until(async () => (await knobs())[0] === 0.2)
  near((await level()).left, () => 0.75)
  await companion.close(hand)
  step('it tells what a hand does in a window, and moves the other knobs there')
}

// Each pair of this one is louder than the one before.
const drums = list.plugins.find((p) => p.name === 'Drums')
if (drums) {
  const { plugin: number, outputs: names } = await companion.open(drums.id, 48000)
  assert.deepEqual(names, ['Out', ...[2, 3, 4, 5, 6, 7, 8].map((i) => `Drum ${i}`)])
  const silence = new Float32Array(9000)
  const hit = { left: silence, right: silence, at: 0, ...place, notes: [{ at: 100, key: 64, velocity: 0.25 }] }
  const { outputs } = await companion.process(number, { ...hit, pairs: 8 })
  for (const [pair, sides] of outputs.entries()) for (const side of sides) near(side, (i) => (i < 100 ? 0 : 0.125 * (pair + 1)))
  await companion.reset(number)
  near((await companion.process(number, hit)).right, (i) => (i < 100 ? 0 : 0.125))
  await companion.close(number)
  step('all eight outputs of an instrument come back in their places')
}

// The instrument next to it says exactly when its keys are down.
const keys = list.plugins.find((p) => p.name === 'Keys')
if (keys) {
  assert.ok(companion.notes && keys.instrument)
  const { plugin: number } = await companion.open(keys.id, 48000)
  const silence = new Float32Array(2000)
  const press = (notes) => companion.process(number, { left: silence, right: silence, at: 0, ...place, notes })
  const { left } = await press([{ at: 100, key: 64, velocity: 0.5 }, { at: 700, key: 32, velocity: 1 }, { at: 1500, key: 64, velocity: 0 }])
  assert.deepEqual([99, 100, 699, 700, 1499, 1500, 1999].map((i) => left[i]), [0, 0.25, 0.25, 0.5, 0.5, 0.25, 0.25])
  assert.equal((await press([])).left[0], 0.25)
  await companion.reset(number)
  assert.equal((await press([])).left[0], 0)
  for (const wrong of [[{ at: 2000, key: 1, velocity: 1 }], [{ at: 0, key: 128, velocity: 1 }], [{ at: 5, key: 1, velocity: 1 }, { at: 4, key: 1, velocity: 0 }], [{ at: 0, key: 1, velocity: NaN }]])
    await assert.rejects(press(wrong), /not right/)
  step('an instrument plays notes on their exact frames')
  assert.ok(companion.wheels)
  const [modulation, bend] = [2 ** 31 + 1, 2 ** 31 + 129]
  const turn = (moves, notes = []) => companion.process(number, { left: silence, right: silence, at: 0, ...place, notes, moves: moves.map(([setting, at, value]) => ({ at, setting, value })) })
  // The test instrument multiplies by twice the bend and adds the modulation. Controller 7 means nothing to it.
  const turned = await turn([[modulation, 0, 0], [modulation, 999, 0], [modulation, 1000, 0.25], [bend, 0, 0.5], [bend, 1500, 1], [2 ** 31 + 7, 0, 1]], [{ at: 0, key: 64, velocity: 0.5 }])
  const heard = (i) => 0.25 * (i < 1500 ? 1 + i / 1500 : 2) + (i < 1000 ? 0 : 0.25)
  const off = turned.left.findIndex((x, i) => Math.abs(x - heard(i)) > 1e-5)
  assert.equal(off, -1, `frame ${off}: ${turned.left[off]}, not ${heard(off)}`)
  // They stay there until the next move.
  assert.equal((await press([])).left[1999], 0.75)
  assert.equal((await turn([[bend, 0, 0.5], [modulation, 0, 0]])).left[1999], 0.25)
  // Pressure is controller 128, and goes the same way. The test instrument takes it away.
  const pressure = 2 ** 31 + 128
  const pressed = await turn([[pressure, 0, 0], [pressure, 1000, 0.125]])
  assert.deepEqual([0, 500, 1000, 1999].map((i) => pressed.left[i]), [0.25, 0.1875, 0.125, 0.125])
  await companion.close(number)
  step('it follows the bend and modulation wheels and the pressure of the keyboard exactly')
}

// One plugin takes its second input away from its first, and says -1 while that is off.
for (const name of ['Listener', 'Mono Listener']) {
  const listener = list.plugins.find((p) => p.name === name)
  if (!listener) continue
  assert.ok(companion.sides && !plugin.side)
  const { plugin: number, side } = await companion.open(listener.id, 48000)
  assert.equal(side, true)
  const [main, left, right] = [noise.subarray(0, 3000), noise.subarray(5000, 8000), noise.subarray(9000, 12000)]
  const hear = (more) => companion.process(number, { left: main, right: main, at: 0, ...place, ...more })
  assert.ok((await hear({ side: [left, right] })).left.every((x) => x === -1))
  await companion.listen(number, true)
  const heard = await hear({ side: [left, right], moves: [{ at: 0, setting: 1, value: 0.5 }], notes: [{ at: 5, key: 1, velocity: 1 }] })
  const mono = name !== 'Listener'
  for (let i = 0; i < 3000; i++) {
    const [a, b] = mono ? [(left[i] + right[i]) / 2, (left[i] + right[i]) / 2] : [left[i], right[i]]
    assert.ok(Math.abs(heard.left[i] - main[i] + a) < 1e-6 && Math.abs(heard.right[i] - main[i] + b) < 1e-6, `frame ${i}`)
  }
  assert.deepEqual((await hear({})).left, main.slice(), 'silence without a second input')
  await companion.listen(number, false)
  assert.ok((await hear({})).left.every((x) => x === -1))
  await companion.close(number)
}
await assert.rejects(companion.listen(plugin.plugin, true), /no second input/)
step('a second input arrives on its exact frames')

// The space bar in the window of a plugin is for the song, unless the user writes there.
if (rude && system.key) {
  const { plugin: number } = await companion.open(rude.id, 48000)
  await companion.show(number)
  const spaces = () => events.filter((e) => e.event === 'space').length
  await system.key(exe, 'space')
  await until(() => spaces() === 1)
  await system.key(exe, 'letter')
  await system.key(exe, 'space')
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.equal(spaces(), 1, 'a space between letters')
  await system.key(exe, 'enter')
  await system.key(exe, 'space')
  await until(() => spaces() === 2)
  await companion.close(number)
  step('the space bar in a window is told, except after letters')
}

if (rude) {
  // One that is given up while it opens leaves no process behind. A page may have 64 plugins, so these would fill it.
  for (let i = 0; i < 70; i++) {
    const stop = new AbortController()
    const opening = companion.open(rude.id, 48000, stop.signal)
    stop.abort()
    await assert.rejects(opening, /closed/)
  }
  const { plugin: number } = await companion.open(rude.id, 48000)
  await companion.close(number)
  step('plugins that are given up while they open leave nothing behind')
}

// Its sound tells its controls something on another thread, which is how some analysers get what they draw.
const teller = list.plugins.find((p) => p.name === 'Teller')
if (teller && companion.settings) {
  const { plugin: number } = await companion.open(teller.id, 48000)
  await play(number, 0, new Float32Array(1000).fill(0.25))
  const [{ value }] = await companion.settingsOf(number)
  assert.equal(value, 0.25, 'its window does not hear its sound')
  await companion.close(number)
  step('the window of a plugin hears what its sound tells it')
}

const clock = list.plugins.find((p) => p.name === 'Clock')
if (clock) {
  const { plugin: number } = await companion.open(clock.id, 48000)
  // 120, at beat 2 in 90, and from beat 4 on up to 180 at beat 8. In 4, and in 3 from beat 4 on.
  const head = Array(20).fill(0)
  Object.assign(head, { 1: 120, 2: 4 })
  const words = [3, 1, 2, 90, 0, 4, 90, 0, 8, 180, 1, 4, 3]
  head[14] = 1 + words.length
  const song = clockOf(Float64Array.from([...head, ...words]))
  const blank = new Float32Array(60000)
  let worst = 0
  for (const at of [0, 60000, 120000, 180000]) {
    const { left, right } = await companion.process(number, { left: blank, right: blank, at, ...place, moves: clockIn(song, at, blank.length, 48000) })
    for (let i = 0; i < blank.length; i++) {
      const now = (at + i) / 48000
      const glide = 1 + (2 * 60) / 90
      const top = glide + (60 / 22.5) * Math.log(2)
      const [tempo, beat] = now < 1 ? [120, now * 2] : now < glide ? [90, 2 + (now - 1) * 1.5] : now < top ? [90 * Math.exp((22.5 * (now - glide)) / 60), 4 * Math.exp((22.5 * (now - glide)) / 60)] : [180, 8 + (now - top) * 3]
      const inBar = beat < 4 ? beat : (beat - 4) % 3
      const off = Math.abs(right[i] * 100 - inBar)
      worst = Math.max(worst, Math.min(off, 3 - off))
      // A gliding tempo is steady within 512 frames.
      assert.ok(Math.abs(left[i] * 1000 - tempo) < 0.8, `frame ${at + i}: ${left[i] * 1000}, not ${tempo}`)
    }
  }
  assert.ok(worst < 0.0005, `${worst} beats`)
  await assert.rejects(companion.process(number, { left: blank, right: blank, at: 0, ...place, moves: clockIn(song, 0, 100, 48000).slice(1) }), /not right/)
  step(`the tempo, the beat and the bar are right on every frame, to ${worst.toFixed(6)} beats`)

  // Bars of 3/16 and 1/16, as the one signature of the song and as one that begins at beat 3.
  assert.ok(companion.shortBars)
  const short = (bar, at, moves = []) => companion.process(number, { left: blank, right: blank, at, bpm: 120, beatsPerBar: bar, moves })
  for (const count of [3, 1]) {
    const beats = count / 4
    const change = clockOf(Float64Array.from([...Object.assign(Array(20).fill(0), { 1: 120, 2: 4, 14: 5 }), 0, 1, 3, count + 256 * 16]), true)
    for (const [moves, from, bar] of [[[], 0, beats], [clockIn(change, 0, blank.length, 48000), 3, 4]]) {
      const { right } = await short(bar, 0, moves)
      for (let i = 0; i < blank.length; i++) {
        const beat = i / 24000
        const inBar = beat < from ? beat : (beat - from) % beats
        const off = Math.abs(right[i] * 100 - inBar)
        // The test plugin counts on within a piece of 512 frames, so a bar line in one shows with the next.
        assert.ok(off < 1e-5 || Math.abs(off - beats) < 1e-5 && inBar * 24000 < 512, `${count}/16, frame ${i}: ${right[i] * 100}, not ${inBar}`)
      }
    }
  }
  const row = (value) => [120, 0, 0, value].map((x, i) => ({ at: 0, setting: CLOCK + i, value: x }))
  await short(4, 0, row(0.25))
  for (const wrong of [0, NaN, 0.2, 65]) {
    await assert.rejects(short(wrong, 0), /not right/)
    await assert.rejects(short(4, 0, row(wrong)), /not right/)
  }
  await companion.close(number)
  step('bars of 3/16 and 1/16 begin where they should, and bars of no length are refused')
}

await companion.close(second.plugin)
await assert.rejects(play(second.plugin), /not open/)
companion.end()

// ---- A sound driver, in a build with one that is only a timer
if (await checkDriver({ Socket: page, key, press: (what) => system.press(exe, what) })) step('sound of a driver: 10 s without a late block at a margin of 8 ms, no input without a yes, one page at a time')

// ---- Guessing
const guesser = await connectCompanion({ Socket: page })
await guesser.showCode()
const right = await until(() => codes().length > 1 && codes().at(-1))
const wrong = right === '111111' ? '222222' : '111111'
for (let i = 0; i < 5; i++) await assert.rejects(guesser.enterCode(wrong), /not right/)
await assert.rejects(guesser.enterCode(right), /not right/)
await assert.rejects(guesser.showCode(), /minute/)
guesser.end()
step('five wrong codes end pairing for a while')

// ---- Started by its address, as the page does it, with words behind it that must not matter
if (system.visit) {
  await system.quit(exe)
  await until(async () => !(await connectCompanion({ Socket: page })))
  await system.visit('bloodline-companion:--helper')
  const again = await until(() => connectCompanion({ Socket: page }))
  again.end()
  await system.quit(exe)
  step('the address that it registers starts it')
}
process.exit()
