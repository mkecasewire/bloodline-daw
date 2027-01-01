import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTalkback } from './talkback.js'

const device = { deviceId: 'desk', groupId: 'desk group' }

function rig() {
  const r = { track: new EventTarget(), events: [], requests: 0 }
  r.track.getSettings = () => device
  r.track.stop = () => r.events.push('stop')
  r.talk = createTalkback({
    media: {
      async getUserMedia({ audio }) {
        r.requests++
        assert.equal(audio.deviceId.exact, device.deviceId)
        return { getAudioTracks: () => [r.track] }
      },
    },
    second: { available: () => true, refusesTalk: () => r.refusal, talk() { r.events.push('send'); return () => r.events.push('restore') } },
    input: () => r.input, recording: () => r.recording,
    light: on => r.events.push(on), report: text => r.problem = text,
  })
  return r
}

test('a recording cuts off Talk unless allowed, and even then an armed microphone including its default alias is refused', async () => {
  const r = rig()
  await r.talk.start(device, false)
  r.recording = true
  r.talk.record()
  assert.deepEqual(r.events, ['send', true, 'restore', 'stop', false])
  await r.talk.start(device, false)
  assert.match(r.problem, /off during recording/)
  r.input = { deviceId: 'default', groupId: device.groupId }
  await r.talk.start(device, true)
  assert.match(r.problem, /cannot be used/)
  assert.equal(r.requests, 1)
  r.input = { deviceId: 'singer' }
  await r.talk.start(device, true)
  r.talk.record()
  assert.equal(r.events.at(-1), true)
  r.track.dispatchEvent(new Event('ended'))
  assert.deepEqual(r.events.slice(-3), ['restore', 'stop', false])
})

test('releasing during permission discards the stream, and a held press ends after five minutes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const r = rig()
  const ready = r.talk.start(device)
  r.talk.stop()
  await ready
  assert.deepEqual(r.events, [false, 'stop'])
  await r.talk.start(device)
  t.mock.timers.tick(299999)
  assert.equal(r.events.at(-1), true)
  t.mock.timers.tick(1)
  assert.deepEqual(r.events.slice(-3), ['restore', 'stop', false])
})

test('where the driver offers no Talk, nobody is asked for the microphone', async () => {
  const r = rig()
  r.refusal = 'Talking does not work through an ASIO driver yet.'
  await r.talk.start(device, true)
  assert.deepEqual([r.requests, r.problem, r.events], [0, r.refusal, []])
})
