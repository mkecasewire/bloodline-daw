import assert from 'node:assert/strict'
import { test } from 'node:test'
import { COMPANION, SYSTEM, createPlugins, detectSystem, startCompanion } from './plugins.js'

function rig(companion) {
  const saved = {}
  const shown = []
  const options = []
  const timers = []
  const now = { companion }
  const plugins = createPlugins({
    settings: { get: (name) => saved[name], set: (name, value) => (saved[name] = value) },
    onChange: (state) => shown.push(state),
    connect: async (given) => (options.push(given), now.companion),
    later: (look) => timers.push(look),
  })
  return { plugins, saved, shown, options, timers, now, states: () => shown.map(({ state }) => state) }
}
const LIST = { plugins: [{ name: 'A' }, { name: 'B' }], failed: [{ file: 'C.vst3', why: 'It\ncrashed' }], scanning: false }

test('without a companion the page says so, and looks again when asked', async () => {
  const r = rig(null)
  await r.plugins.find()
  await r.plugins.find()
  assert.deepEqual(r.states(), [COMPANION.looking, COMPANION.missing, COMPANION.looking, COMPANION.missing])
  await r.plugins.showCode()
  await r.plugins.enterCode(1)
  await r.plugins.scan()
  assert.equal(r.shown.length, 4)
})

test('pairing keeps the key, and zeros at the start of a code', async () => {
  const codes = []
  const companion = {
    paired: false,
    showCode: async () => {},
    enterCode: async (code) => {
      codes.push(code)
      if (codes.length === 1) throw new Error('That code is not right')
      return 'the key'
    },
    list: async () => LIST,
  }
  const r = rig(companion)
  await r.plugins.find()
  await r.plugins.showCode()
  await r.plugins.enterCode(12)
  assert.deepEqual(r.shown.at(-1), { state: COMPANION.asking, text: 'That code is not right' })
  assert.equal(r.saved.companionKey, undefined)
  await r.plugins.enterCode(12)
  assert.deepEqual(codes, ['000012', '000012'])
  assert.equal(r.saved.companionKey, 'the key')
  assert.deepEqual(r.shown.at(-1), { state: COMPANION.ready, count: 2, text: 'C.vst3: It crashed' })
})

test('a paired page connects once with its key, follows a scan and notices the end', async () => {
  let scanning = true
  const r = rig({ paired: true, list: async () => ({ ...LIST, scanning }), scan: async () => {} })
  r.saved.companionKey = 'the key'
  await Promise.all([r.plugins.find(), r.plugins.find()])
  assert.deepEqual(r.options.map(({ key }) => key), ['the key'])
  assert.equal(r.shown.at(-1).state, COMPANION.scanning)
  scanning = false
  r.options[0].onEvent({ event: 'scanned' })
  await new Promise(setImmediate)
  assert.equal(r.shown.at(-1).state, COMPANION.ready)
  r.options[0].onClose()
  assert.equal(r.shown.at(-1).state, COMPANION.missing)
})

test('a companion that starts later is found without asking, and so is one that starts again', async () => {
  const r = rig(null)
  await r.plugins.find()
  await r.plugins.find()
  assert.equal(r.timers.length, 1)
  await r.timers.shift()()
  assert.equal(r.shown.length, 4)
  r.now.companion = { paired: true, list: async () => LIST }
  await r.timers.shift()()
  assert.equal(r.shown.at(-1).state, COMPANION.ready)
  assert.equal(r.timers.length, 0)
  r.options.at(-1).onClose()
  await r.timers.shift()()
  assert.deepEqual(r.states().slice(-3), [COMPANION.ready, COMPANION.missing, COMPANION.ready])
  assert.equal(r.timers.length, 0)
})

test('starting the companion leaves the page where it is', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const frames = []
  const document = {
    createElement: (name) => ({ name, remove() { frames.splice(frames.indexOf(this), 1) } }),
    body: { append: (frame) => frames.push(frame) },
  }
  startCompanion(document)
  assert.deepEqual(frames.map(({ name, hidden, src }) => ({ name, hidden, src })), [{ name: 'iframe', hidden: true, src: 'bloodline-companion:start' }])
  t.mock.timers.tick(60_000)
  assert.equal(frames.length, 0)
})

test('detectSystem recognizes Windows, macOS, and Linux from userAgentData and legacy fields', () => {
  assert.equal(detectSystem({ userAgentData: { platform: 'Windows', mobile: false } }), SYSTEM.windows)
  assert.equal(detectSystem({ userAgentData: { platform: 'macOS', mobile: false } }), SYSTEM.mac)
  assert.equal(detectSystem({ userAgentData: { platform: 'Linux', mobile: false } }), SYSTEM.linux)
  assert.equal(detectSystem({ platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }), SYSTEM.windows)
  assert.equal(detectSystem({ platform: 'MacIntel', maxTouchPoints: 0, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }), SYSTEM.mac)
  assert.equal(detectSystem({ platform: 'Linux x86_64', userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' }), SYSTEM.linux)
})

test('detectSystem treats Android, iPadOS, ChromeOS, and unknown navigators as unknown', () => {
  assert.equal(detectSystem({ userAgentData: { platform: 'Linux', mobile: true }, userAgent: 'Mozilla/5.0 (Linux; Android 14)' }), SYSTEM.unknown)
  assert.equal(detectSystem({ userAgentData: { platform: 'Linux', mobile: false }, userAgent: 'Mozilla/5.0 (Linux; Android 14; Tablet)' }), SYSTEM.unknown)
  assert.equal(detectSystem({ platform: 'Linux aarch64', userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)' }), SYSTEM.unknown)
  assert.equal(detectSystem({ platform: 'MacIntel', maxTouchPoints: 5, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }), SYSTEM.unknown)
  assert.equal(detectSystem({ userAgentData: { platform: 'Chrome OS', mobile: false }, userAgent: 'Mozilla/5.0 (X11; CrOS x86_64)' }), SYSTEM.unknown)
  assert.equal(detectSystem({ platform: 'Linux x86_64', userAgent: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)' }), SYSTEM.unknown)
  assert.equal(detectSystem({}), SYSTEM.unknown)
  assert.equal(detectSystem(null), SYSTEM.unknown)
})

test('plugin preset requests distinguish Keep from the last place in My sounds', async () => {
  const { plugins } = rig()
  const called = []
  const tracks = { preset: (...args) => called.push(args) }
  const plugin = { id: 'AB13', name: 'Keys', state: 'QUJD' }
  const sounds = { preset: i => i === 999 && plugin }
  await plugins.preset(777, sounds, tracks)
  await plugins.preset(1000 * 2 ** 32 + 777, sounds, tracks)
  assert.deepEqual(called, [[777, null], [777, plugin]])
  await assert.rejects(plugins.preset(2 ** 32 + 777, sounds, tracks), /no longer/)
})

test('the installed program uses its own address and key, without storing a browser pairing or falling back', async () => {
  const address = { key: '1'.repeat(64), url: 'ws://127.0.0.1:51904/' }
  const states = []
  const tried = []
  const settings = { get: assert.fail, set: assert.fail }
  const setup = value => createPlugins({
    host: { on() {}, ask: name => { assert.equal(name, 'companion'); return value } },
    settings, onChange: ({ state }) => states.push(state),
    connect: async ({ url, key }) => { tried.push({ url, key }); return { paired: true, list: async () => LIST } },
  })
  const installed = setup(address)
  assert.ok(installed.known())
  await installed.find()
  assert.equal(states.at(-1), 8 + COMPANION.ready)
  await setup(null).find()
  assert.equal(states.at(-1), 8 + COMPANION.missing)
  assert.deepEqual(tried, [address])
})
