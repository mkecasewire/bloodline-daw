import assert from 'node:assert/strict'
import test from 'node:test'
import { stagePlayer } from './setlist.js'
import { reached, viewOf } from './set-view.js'

const moment = (second, part, next, bars, chord = '', chord_next = '', words = '', words_next = '') => ({ second, part, next, bars, chord, chord_next, words, words_next })
const counts = Array.from({ length: 8 }, (_, i) => ({ second: i / 2, count: i % 4, many: 4 }))
const sheets = {
  1: { parts: true, chords: true, words: true, counts, moments: [
    moment(0, 'Verse', 'Chorus', 1, 'C', 'F', 'One line', 'Another line'), moment(2, 'Chorus', '', 1, 'F', '', 'Another line')] },
  2: { parts: false, chords: false, words: false, counts, moments: [moment(0, '', '', 2), moment(2, '', '', 1)] },
  3: { parts: false, chords: true, words: false, counts, moments: [moment(0, '', '', 2, 'Am')] },
}
const entries = [1, 2, 3].map(id => ({ id, name: 'Song ' + id, note: id === 2 ? 'Capo 2' : '', beat: id === 2, description: '120 BPM · C major' }))
const prepare = id => ({ name: 'Song ' + id, description: '120 BPM · C major', sheet: sheets[id], buffer: { duration: 4, length: 192000 }, paces: [{ second: 0, beat: 0, bpm: 120, rise: 0 }] })

function clock() {
  return {
    currentTime: 0,
    createGain: () => ({ connect() {}, disconnect() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {} } }),
    createBufferSource: () => ({ connect() {}, start() {}, stop() {}, disconnect() {} }),
  }
}

test('Next goes through three songs with and without chords, and the last says that it is the last', async () => {
  const audio = clock()
  const player = stagePlayer(audio, entries, prepare, () => {})
  const view = played => viewOf(player.state(), entries, played)
  await player.preload()
  // Before the first song.
  let now = view(0)
  assert.deepEqual([now.state, now.song, now.about, now.chord, now.count], ['Ready to play', 'Song 1', '120 BPM · C major', 'C', -1])
  assert.deepEqual([now.upNext, now.later], ['Song 2', ['Song 3']])

  await player.advance()
  now = view(1.9)
  assert.deepEqual([now.part, now.partNext, now.bars, now.barsLabel, now.chord, now.chordNext, now.words, now.wordsNext, now.count],
    ['Verse', 'Next: Chorus', '1', 'bar left', 'C', 'Next: F', 'One line', 'Another line', 3])
  now = view(2)
  assert.deepEqual([now.part, now.partNext, now.chord, now.chordNext, now.count], ['Chorus', 'Then the end', 'F', '', 0])
  assert.deepEqual([now.upNext, now.upNextAbout, now.later], ['Song 2', '120 BPM · C major · On the beat · Capo 2', ['Song 3']])

  for (const next of ['Song 2', 'Song 3']) {
    player.advance()
    // Queued, it is still what comes next.
    assert.equal(view(3).upNext, next)
    const { current } = player.state()
    audio.currentTime = current.end
    current.source.onended()
    await Promise.resolve()
    now = view(0)
    assert.equal(now.song, next)
    if (next === 'Song 2') assert.deepEqual([now.part, now.partNext, now.chord, now.words, now.bars, now.later], ['', '', '', '', '2', []])
  }
  assert.deepEqual([now.chord, now.upNext, now.upNextAbout], ['Am', 'This is the last song.', ''])
  player.state().current.source.onended()
  now = view(0)
  assert.deepEqual([now.state, now.song, now.upNext, now.bars], ['', 'End of set', '', ''])
  player.stop()
})

test('a moment is found by its second', () => {
  const list = [{ second: 0 }, { second: 1 }, { second: 2 }]
  assert.deepEqual([-1, 0, 0.99, 1, 5].map(x => reached(list, x).second), [0, 0, 0, 1, 2])
})
