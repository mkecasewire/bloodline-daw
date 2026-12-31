import assert from 'node:assert/strict'
import { test } from 'node:test'
import { COMPANION, SYSTEM } from './plugins.js'
import { createSecondOutput } from './second-output.js'
import { createSoundDriver, driverNeeds, usableBuffers } from './sound-driver.js'
import { openSettings } from './settings.js'

const ID = 'a'.repeat(32)
const OFFER = { name: 'Box', inputs: ['Mic 1', 'Mic 2', 'Line'], outputs: ['Left', 'Right', 'Phones left', 'Phones right'],
  rates: [44100, 48000, 96000], rate: 44100, buffers: [64, 128, 2048], buffer: 128, panel: true, listening: true }

/** A page with a companion that has one driver. `offer` can be changed, and `refuse` makes the next starts fail with its reason. */
function page(settings = openSettings(() => ({ getItem: () => null, setItem() {} }))) {
  const it = { settings, offer: { ...OFFER }, refuse: null, starts: [], words: [], line: '', busy: false, live: null }
  const audio = {
    sampleRate: () => 48000,
    async useDriver(asked) {
      it.live = null
      if (!asked) return null
      it.starts.push(asked)
      const why = it.refuse?.(asked)
      if (why) { asked.onGone(why); return null }
      const { rate, buffer } = asked
      return (it.live = { asked, info: { ...it.offer, rate, buffer, in: 180, out: 196, margin: 384, late: 0 }, panel() {} })
    },
  }
  it.companion = {
    drivers: true,
    listDrivers: async () => [{ id: ID, name: 'Box' }],
    async driver(words) {
      it.words.push(words)
      if (it.gone) throw Error('This driver is not on this computer')
      return { ...it.offer }
    },
  }
  it.driver = createSoundDriver({ audio, settings, system: SYSTEM.windows, onChange: (shown) => (it.shown = shown), trouble: (text) => (it.line = text), busy: () => it.busy })
  return it
}

test('one sentence says what a driver needs', () => {
  const companion = { drivers: true }
  assert.match(driverNeeds({ system: SYSTEM.mac, companion: null, drivers: [] }), /needs Windows/)
  assert.match(driverNeeds({ system: SYSTEM.windows, companion: null, drivers: [] }), /connect the companion/)
  assert.match(driverNeeds({ system: SYSTEM.windows, companion: { drivers: false }, drivers: [] }), /newest companion/)
  assert.match(driverNeeds({ system: SYSTEM.windows, companion, drivers: [] }), /no ASIO driver/)
  assert.equal(driverNeeds({ system: SYSTEM.windows, companion, drivers: [{}] }), '')
})

test('a chosen driver gets a rate, a buffer and outputs that it has, and changes are kept for this browser', async () => {
  const it = page()
  await it.driver.use(it.companion)
  assert.deepEqual([it.shown.names, it.shown.chosen, it.starts.length], [['Box'], 0, 0])
  await it.driver.choose(1)
  // The page's own rate, and the driver's own buffer. 2,048 frames cannot be answered in time.
  const [{ rate, buffer, inputs, outputs }] = it.starts
  assert.deepEqual({ rate, buffer, inputs, outputs }, { rate: 48000, buffer: 128, inputs: [0, 1, 2], outputs: [0, 1] })
  assert.deepEqual(it.words, [`open ${ID}`, 'close'])
  assert.deepEqual(it.shown.runs, { numbers: [48000, 128, 180, 196, 384, 0, 0, 1, 1, 3, 44100, 48000, 96000, 64, 128], pairs: ['Left, Right', 'Phones left, Phones right'] })
  await it.driver.change(2)
  await it.driver.change(1000)
  await it.driver.change(2001)
  assert.deepEqual(it.settings.get('soundDriver'), { id: ID, name: 'Box', rate: 96000, buffer: 64, pair: 1 })
  assert.deepEqual(it.live.asked.outputs, [2, 3])
  await it.driver.choose(0)
  assert.deepEqual([it.live, it.settings.get('soundDriver'), it.shown.chosen, it.shown.runs], [null, undefined, 0, null])
})

test('another pair of the driver is the second output, and Main never takes it over in silence', async () => {
  const it = page()
  const lists = [], said = []
  const nothing = () => assert.fail('The browser has no part in it')
  const context = { destination: { maxChannelCount: 2 } }
  const second = createSecondOutput({
    audio: { context: () => context, connectSecond: nothing, second: (message) => (it.told = message) }, driver: it.driver, settings: it.settings,
    media: { enumerateDevices: async () => [{ kind: 'audiooutput', deviceId: 'h', groupId: 'h', label: 'Headphones' }] },
    onChange: (list) => lists.push(list), missing: (text) => said.push(text), newContext: nothing,
  })
  await it.driver.use(it.companion)
  await it.driver.choose(1)
  await second.refresh()
  assert.deepEqual(lists.at(-1), { names: ['Outputs 3 and 4: Phones left, Phones right'], chosen: 0, whole: false })
  await second.use(1)
  assert.deepEqual([it.live.asked.outputs, lists.at(-1).chosen, second.available(), it.told.what], [[0, 1, 2, 3], 1, true, 1])
  // Nothing opens again without a reason, and other settings keep it.
  await second.refresh()
  assert.equal(it.starts.length, 2)
  await it.driver.change(1000)
  assert.deepEqual([it.live.asked.buffer, it.live.asked.outputs], [64, [0, 1, 2, 3]])
  // Main goes to that pair. What only the player may hear is then nowhere.
  await it.driver.change(2001)
  await second.refresh()
  assert.deepEqual([it.live.asked.outputs, it.told.what, second.available()], [[2, 3], 1, false])
  assert.match(said.at(-1), /^Outputs 3 and 4: .* is not available as the second output/)
  await it.driver.change(2000)
  await second.refresh()
  assert.deepEqual([it.live.asked.outputs, said.at(-1)], [[0, 1, 2, 3], ''])
  await second.use(0)
  assert.deepEqual([it.live.asked.outputs, it.told.what], [[0, 1], 0])
})

test('after a reload the driver is taken again, or one line says why the browser plays', async () => {
  const before = page()
  await before.driver.use(before.companion)
  await before.driver.choose(1)
  await before.driver.change(1000)
  const { settings } = before

  const same = page(settings)
  await same.driver.use(same.companion)
  assert.equal(same.live.asked.buffer, 64)
  assert.equal(same.line, '')

  const without = page(settings)
  without.driver.heard(COMPANION.missing)
  assert.match(without.line, /“Box” is not available, so the sound comes from the browser/)
  // The companion was started later. A song that plays goes on.
  without.busy = true
  await without.driver.use(without.companion)
  assert.equal(without.live, null)
  assert.match(without.shown.words, /Press its name/)
  await without.driver.choose(1)
  assert.equal(without.live.asked.buffer, 64)
  assert.equal(without.line, '')

  const unplugged = page(settings)
  unplugged.gone = true
  await unplugged.driver.use(unplugged.companion)
  assert.match(unplugged.line, /not on this computer/)
  assert.deepEqual([unplugged.shown.chosen, unplugged.shown.runs, unplugged.live], [1, null, null])

  const removed = page(settings)
  removed.companion.listDrivers = async () => [{ id: 'b'.repeat(32), name: 'Other' }]
  await removed.driver.use(removed.companion)
  assert.match(removed.line, /not on this computer any more/)
  assert.deepEqual([removed.shown.names, removed.shown.chosen], [['Other', 'Box'], 2])
})

test('late blocks, a reset and the end of a driver reach the page', async () => {
  const it = page()
  await it.driver.use(it.companion)
  await it.driver.choose(1)
  Object.assign(it.live.info, { late: 3, margin: 512 })
  it.live.asked.onLate(3, it.live.info)
  assert.deepEqual(it.shown.runs.numbers.slice(4, 6), [512, 3])
  // Its window changed what it offers.
  it.offer = { ...OFFER, buffers: [256], buffer: 256 }
  it.live.asked.onReset()
  await new Promise((done) => setTimeout(done))
  assert.equal(it.live.asked.buffer, 256)
  it.live.asked.onGone('The interface was unplugged')
  assert.equal(it.shown.runs, null)
  assert.match(it.shown.words, /^The interface was unplugged\.\n/)
})

test('somebody who refuses the inputs still plays through the driver', async () => {
  const it = page()
  it.refuse = ({ inputs }) => {
    if (!inputs.length) return ''
    it.offer = { ...it.offer, listening: false }
    return 'Not allowed'
  }
  await it.driver.use(it.companion)
  await it.driver.choose(1)
  assert.deepEqual(it.live.asked.inputs, [])
  assert.equal(it.shown.runs.numbers[8], 0)
})

test('a setting that fails leaves the one that worked', async () => {
  const it = page()
  await it.driver.use(it.companion)
  await it.driver.choose(1)
  it.refuse = ({ rate }) => (rate === 96000 ? 'No clock at this rate' : '')
  await it.driver.change(2)
  assert.match(it.shown.words, /No clock at this rate/)
  await it.driver.choose(1)
  assert.equal(it.live.asked.rate, 48000)
})

test('a rate at which no buffer fits leaves the driver playing', async () => {
  const it = page()
  Object.assign(it.offer, { rates: [48000, 96000], buffers: [2048], buffer: 2048 })
  it.settings.set('soundDriver', { id: ID, name: 'Box', rate: 96000, buffer: 2048, pair: 0 })
  await it.driver.use(it.companion)
  const { live, shown } = it
  assert.equal(live.asked.rate, 96000)
  await it.driver.change(0)
  assert.equal(it.live, live)
  assert.deepEqual(it.shown.runs, shown.runs)
  assert.equal(it.settings.get('soundDriver').rate, 96000)
  assert.match(it.line, /plays on as it was.*smaller/)
  // The next change that works takes the line away.
  await it.driver.change(1)
  assert.equal(it.line, '')
})

test('a long list without the usual sizes still has buffers, with the driver’s own', async () => {
  const buffers = Array.from({ length: 10 }, (_, i) => 48 * (i + 1))
  assert.deepEqual(usableBuffers(buffers, 48000), [48, 96, 144, 192, 240, 288, 336, 384, 432])
  const it = page()
  Object.assign(it.offer, { buffers, buffer: 480 })
  await it.driver.use(it.companion)
  await it.driver.choose(1)
  assert.equal(it.live.asked.buffer, 480)
  assert.deepEqual(it.shown.runs.numbers.slice(13), [48, 96, 144, 192, 240, 288, 336, 384, 480])
  await it.driver.change(1000)
  assert.equal(it.live.asked.buffer, 48)
})

test('a long list of buffers keeps the usual sizes and the chosen one', () => {
  const all = Array.from({ length: 128 }, (_, i) => 8 * (i + 1))
  assert.deepEqual(usableBuffers(all, 48000, 200), [8, 16, 32, 64, 128, 200, 256, 512, 1024])
})
