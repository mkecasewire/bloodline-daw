// Finding an Ardour session and its files: node --test web/ardour.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isArdour, joined, readArdour, withMidi } from './ardour.js'

function file(path, bytes = 'x') {
  return Object.defineProperty(new File([bytes], path.split('/').at(-1)), 'webkitRelativePath', { value: path })
}

test('a session is found beside its snapshots, with its MIDI files', async () => {
  const wave = file('Song/interchange/Song/audiofiles/a.wav')
  const all = [file('Song/Before.ardour', 'old'), file('Song/Song.ardour', '<Session/>'), wave, file('Song/interchange/Song/midifiles/k.mid', 'abc'), file('Song/interchange/Song/midifiles/l.mid', 'de')]
  const { name, bytes, midi, files } = await readArdour(all)
  assert.equal(name, 'Song')
  assert.equal(new TextDecoder().decode(bytes), '<Session/>')
  assert.deepEqual(midi.names, ['k.mid', 'l.mid'])
  assert.deepEqual([...midi.sizes], [3, 2])
  assert.equal(new TextDecoder().decode(midi.bytes), 'abcde')
  assert(files.includes(wave))
  await assert.rejects(readArdour([wave]), /no Ardour session/)
  await assert.rejects(readArdour([file('a/One.ardour'), file('a/Two.ardour')]), /several/)
  assert(isArdour('x.ardour') && !isArdour('x.ardour.bak'))
})

test('the two files of a stereo recording become one', () => {
  const { rate, channels } = joined({ rate: 48000, channels: [Float32Array.of(1, 2, 3)] }, { rate: 48000, channels: [Float32Array.of(4)] })
  assert.equal(rate, 48000)
  assert.deepEqual(channels.map((data) => [...data]), [[1, 2, 3], [4, 0, 0]])
})

test('MIDI files that lie elsewhere come before those of the session', async () => {
  const { midi } = await readArdour([file('Song/Song.ardour'), file('Song/k.mid', 'abc')])
  assert.equal(await withMidi(midi, [file('a.wav')]), midi)
  const both = await withMidi(midi, [file('Other/l.mid', 'de'), file('a.wav')])
  assert.deepEqual([both.names, [...both.sizes], new TextDecoder().decode(both.bytes)], [['l.mid', 'k.mid'], [2, 3], 'deabc'])
})
