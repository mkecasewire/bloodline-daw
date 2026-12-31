// The watch over the sound with a made-up output and time of day.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { watchSound } from './devices.js'

function rig({ active = true } = {}) {
  const r = { time: 1e12, active, log: [] }
  r.output = { state: 'running', currentTime: 0, suspend: async () => r.log.push('suspend') }
  watchSound({
    context: () => r.output,
    active: () => r.active,
    onQuiet: () => r.log.push('quiet'),
    onStuck: () => r.log.push('stuck'),
    renew: () => {
      r.log.push('renew')
      r.output = { ...r.output, currentTime: 0 }
    },
    onSlept: () => r.log.push('slept'),
    onBack: (renewed) => r.log.push(renewed ? 'back anew' : 'back'),
    onCheck: ({ moves, silent }) => (r.last = { moves, silent }),
    now: () => r.time,
    every: (check) => (r.check = check),
  })
  /** Lets `ms` pass between checks of 250 ms, with the sound running at `speed`. */
  r.run = (ms, speed = 1, step = 250) => {
    for (let t = 0; t < ms; t += step) {
      r.time += step
      r.output.currentTime += (speed * step) / 1000
      r.check()
    }
    return r.log.splice(0)
  }
  return r
}

const cases = [
  ['sound that runs says nothing', (r) => r.run(60_000), []],
  ['a short pause says nothing', (r) => [...r.run(1000), ...r.run(750, 0), ...r.run(1000)], []],
  ['a pause of two seconds is told and taken back', (r) => [...r.run(2000, 0), ...r.run(500)], ['quiet', 'back']],
  ['an output that stands still is started again, then replaced', (r) => [...r.run(10_000, 0), ...r.run(500)],
    ['quiet', 'stuck', 'suspend', 'renew', 'back anew']],
  ['one that the system paused is not replaced', (r) => {
    r.output.state = 'suspended'
    return [...r.run(20_000, 0), ...r.run(500)]
  }, ['quiet', 'stuck', 'back']],
  ['an hour of sleep between two checks', (r) => [...r.run(1000), ...r.run(3_600_000, 0.00001, 3_600_000), ...r.run(1000)], ['slept']],
  ['a pause of a minute while the page is awake', (r) => {
    r.output.state = 'suspended'
    return [...r.run(60_000, 0), ...r.run(500)]
  }, ['quiet', 'stuck', 'slept', 'back']],
  ['a hidden page that checks once a minute while the sound goes on', (r) => r.run(600_000, 1, 60_000), []],
  ['sleep while nothing plays is told, a silent output is not', (r) => {
    r.active = false
    return [...r.run(20_000, 0), ...r.run(500), ...r.run(3_600_000, 0, 3_600_000)]
  }, ['slept']],
  ['a clock of the computer that was set back', (r) => {
    r.time -= 3_600_000
    return r.run(5000)
  }, []],
  ['no output yet', (r) => {
    r.output = null
    r.check()
    return r.log
  }, []],
]
for (const [name, act, want] of cases) test(name, () => assert.deepEqual(act(rig()), want))

test('every check tells whether the clock moves and how long it has not', () => {
  const r = rig()
  r.run(1000)
  assert.deepEqual(r.last, { moves: true, silent: 0 })
  r.run(1500, 0)
  assert.deepEqual(r.last, { moves: false, silent: 6 })
  r.active = false
  r.run(500, 0)
  assert.deepEqual(r.last, { moves: false, silent: 0 })
})

test('a driver clock takes over from a resting browser without waking its speakers', () => {
  const r = rig()
  r.output.state = 'suspended'
  r.run(750, 0)
  r.output = { state: 'running', currentTime: 1 }
  assert.deepEqual(r.run(2000), [])
  assert.deepEqual(r.run(7000, 0), ['quiet', 'stuck'])
})
