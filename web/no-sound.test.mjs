// What is said without sound, with made-up outputs. The rules of real browsers are in tools/no_sound_check.mjs.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { CLICK, createAdvice, HELD, NONE, STILL, waitsForClick, whyPaused } from './no-sound.js'

function rig({ outputs = 2, channels = 2, rate = 48000 } = {}) {
  const r = { outputs, blocked: false, busy: false, said: [], rates: [] }
  const open = (sampleRate) => ({ sampleRate, currentTime: 0, state: 'suspended', destination: { maxChannelCount: channels } })
  r.context = open(rate)
  r.advice = createAdvice({
    outputs: () => r.outputs,
    blocked: () => r.blocked,
    busy: () => r.busy,
    say: (text) => r.said.push(text),
    renew(wanted) {
      r.rates.push(wanted)
      r.context = open(wanted ?? rate)
    },
  })
  let silent = 0
  /** Lets `seconds` pass with four checks each. */
  r.run = (seconds, moves = false, active = true) => {
    for (let i = 0; i < seconds * 4; i++) {
      if (moves) r.context.currentTime += 0.25
      silent = moves || !active ? 0 : silent + 1
      r.advice.check({ context: r.context, moves, silent, active })
    }
    return r.said.splice(0)
  }
  r.plugIn = () => {
    r.outputs &&= 1
    r.context.destination.maxChannelCount = 2
  }
  return r
}

test('a normal start says nothing, not even if it takes seconds', () => {
  const r = rig()
  assert.deepEqual([...r.run(4.5), ...r.run(60, true)], [])
})

test('a page that nobody clicked asks for a click until the sound may start', () => {
  const r = rig()
  r.blocked = true
  assert.deepEqual(r.run(10, false, false), [], 'nothing should sound yet')
  assert.deepEqual(r.run(5), [CLICK])
  r.blocked = false
  assert.deepEqual([...r.run(1), ...r.run(5, true)], [''])
})

test('WebKit can play while reporting zero output channels', () => {
  const r = rig({ outputs: null, channels: 0 })
  r.context.state = 'running'
  assert.deepEqual(r.run(5, true), [])
  assert.deepEqual(r.rates, [])
})

test('Firefox without an output says so and goes on by itself with a new one', () => {
  const r = rig({ outputs: null, channels: 0 })
  assert.deepEqual(r.run(40), [NONE])
  r.plugIn()
  assert.deepEqual([...r.run(2), ...r.run(5, true)], [''])
  assert.deepEqual(r.rates, [])
})

test('Firefox that stays silent with a new output gets another AudioContext, at another rate', () => {
  for (const [rate, other] of [[44100, 48000], [48000, 44100]]) {
    const r = rig({ outputs: null, channels: 0, rate })
    // Nothing has to play for that.
    r.run(5, false, false)
    r.plugIn()
    r.blocked = true
    r.run(10, false, false)
    assert.deepEqual(r.rates, [], 'waits for the click first')
    r.blocked = false
    r.run(10, false, false)
    assert.deepEqual(r.rates, [other])
  }
})

test('Chrome plays on without an output, which is said while something plays', () => {
  const r = rig({ outputs: 0 })
  assert.deepEqual(r.run(5, true, false), [])
  assert.deepEqual(r.run(5, true), [NONE])
  r.plugIn()
  r.outputs = 1
  r.busy = true
  r.run(5, true)
  assert.deepEqual(r.rates, [], 'a recording goes on')
  r.busy = false
  assert.deepEqual(r.run(5, true), [])
  assert.deepEqual(r.rates, [undefined])
})

test('a device that does not start is tried again with Play', () => {
  const r = rig()
  r.advice.retry(r.context)
  assert.deepEqual(r.rates, [])
  assert.deepEqual(r.run(6), [HELD])
  r.advice.retry(r.context)
  assert.deepEqual(r.rates, [44100])
  assert.deepEqual(r.run(1, true), [''])
})

test('sound that ran and stands still is told after a second and taken back', () => {
  const r = rig()
  r.run(5, true)
  assert.deepEqual(r.run(0.75), [])
  assert.deepEqual(r.run(5), [STILL])
  assert.deepEqual(r.run(5, false, false), [], 'it stays while nothing plays')
  assert.deepEqual(r.run(1, true), [''])
})

test('whether the browser waits for a click', () => {
  const waits = (context, page) => waitsForClick(context, page)
  const policy = (answer) => ({ getAutoplayPolicy: () => answer, userActivation: { hasBeenActive: false } })
  assert.equal(waits({}, policy('disallowed')), true)
  // The person has allowed sound for this site.
  assert.equal(waits({}, policy('allowed')), false)
  assert.equal(waits({}, { userActivation: { hasBeenActive: false } }), true)
  assert.equal(waits({}, { userActivation: { hasBeenActive: true } }), false)
  assert.equal(waits({ state: 'interrupted' }, policy('allowed')), true)
  assert.equal(waits({}, {}), false)
  assert.equal(whyPaused({ destination: { maxChannelCount: 0 } }), NONE)
  assert.equal(whyPaused({ state: 'interrupted', destination: { maxChannelCount: 2 } }), CLICK)
  assert.equal(whyPaused({}), '')
})

test('the guide has the same sentences', () => {
  const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
  const guide = read('docs/guide/sound.md').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ')
  const song = [...read('app/silent_song.blood').matchAll(/^const \w+: str = "(.*)"$/gm)].map(([, text]) => text)
  assert.equal(song.length, 9)
  for (const text of [CLICK, NONE, HELD, STILL, ...song]) assert.ok(guide.includes(text), text)
})
