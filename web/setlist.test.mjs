import assert from 'node:assert/strict'
import test from 'node:test'
import { nextLabel, prepareSong, stagePlayer } from './setlist.js'

const song = id => ({
  name: 'Song ' + id,
  buffer: { duration: 4, length: 192000 },
  paces: [{ second: 0, beat: 0, bpm: 120, rise: 0 }, { second: 1, beat: 2, bpm: 60, rise: 0 }],
})

function clock() {
  const live = new Set()
  return {
    currentTime: 0, live,
    createGain: () => ({ connect() {}, disconnect() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {} } }),
    createBufferSource: () => ({
      connect() {},
      start(time) { this.startTime = time; live.add(this) },
      stop(time) { this.stopTime = time },
      disconnect() { live.delete(this) },
    }),
  }
}

test('three mixes meet on the last frame or the next beat after a tempo change', async () => {
  const audio = clock()
  const player = stagePlayer(audio, [{ id: 1 }, { id: 2 }, { id: 3, beat: true }], song, () => {})
  await player.preload()
  await player.advance()
  const one = player.state().current
  audio.currentTime = 0.25
  player.advance()
  assert.equal(player.state().pending.source.startTime, one.end)
  audio.currentTime = one.end
  one.source.onended()
  await Promise.resolve()
  const two = player.state().current
  audio.currentTime = 5.1
  player.advance()
  assert.equal(two.source.stopTime, 6)
  assert.equal(player.state().pending.source.startTime, 6)
  player.stop()
  assert.equal(audio.live.size, 0)
})

test('a missing recording holds the current song, and Skip prepares the following song', async () => {
  const audio = clock()
  const json = new TextEncoder().encode('{"samples":[]}')
  const store = { readSong: () => json, wholeSong: () => ({ missing: 1 }) }
  const player = stagePlayer(audio, [{ id: 1 }, { id: 2 }, { id: 3 }],
    (id, used, signal) => id === 2 ? prepareSong({ store }, id, audio, used, signal) : song(id), () => {})
  await player.preload()
  await player.advance()
  assert.match(player.state().issue, /recording is missing/)
  assert.equal(player.state().current.source.stopTime, undefined)
  await player.skip()
  assert.equal(player.state().next.id, 3)
  player.stop()
})

test('ten songs retain the same audio as two', async () => {
  const audio = clock()
  const player = stagePlayer(audio, Array.from({ length: 10 }, (_, id) => ({ id })), song, () => {})
  await player.preload()
  await player.advance()
  for (let i = 1; i <= 9; i++) {
    const { current, next } = player.state()
    assert.equal(current.id, i - 1)
    assert.equal(next.id, i)
    player.advance()
    assert.equal(audio.live.size, 2)
    assert.equal(Array.from(audio.live).reduce((n, source) => n + source.buffer.length, 0), 384000)
    audio.currentTime = current.end
    current.source.onended()
    await Promise.resolve()
    assert.equal(audio.live.size, 1)
  }
  player.stop()
  assert.equal(audio.live.size, 0)
})

test('the button says when the last song has started', async () => {
  const player = stagePlayer(clock(), [{ id: 1 }, { id: 2 }], song, () => {})
  const label = () => nextLabel(player.state(), player.state().pending || player.state().next)
  await player.preload()
  assert.equal(label(), 'Start')
  await player.advance()
  assert.equal(label(), 'Next')
  player.advance()
  assert.equal(label(), 'Queued')
  player.state().current.source.onended()
  assert.equal(label(), 'Last song')
  player.stop()
})
