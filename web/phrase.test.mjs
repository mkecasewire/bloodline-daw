import assert from 'node:assert/strict'
import test from 'node:test'
import { createPhrase } from './phrase.js'

function player(phrases) {
  const heard = []
  let time = 0
  let waiting
  const phrase = createPhrase({
    read: () => phrases.shift() ?? [],
    play: (...note) => heard.push([time, ...note]),
    now: () => time,
    later: (job, ms) => { waiting = { job, at: time + ms }; return waiting },
    cancel: (timer) => { if (timer === waiting) waiting = undefined },
  })
  const run = (until) => {
    while (waiting && waiting.at <= until) {
      const { job, at } = waiting
      waiting = undefined
      time = at
      job()
    }
    time = until
  }
  return { heard, phrase, run }
}

test('the notes wait for the instrument, and a repeated one ends before it begins again', () => {
  const { heard, phrase, run } = player([[7, 0.1, 0, 0.5, 60, 0.8, 0.5, 0.25, 60, 0.6]])
  phrase.start()
  assert.deepEqual(heard, [])
  run(2000)
  assert.deepEqual(heard, [[100, 7, 60, 0.8, true], [600, 7, 60, 0, false], [600, 7, 60, 0.6, true], [850, 7, 60, 0, false]])
})

test('another phrase and the end of the panel leave no note hanging', () => {
  const { heard, phrase, run } = player([[7, 0, 0, 5, 48, 0.8, 0, 5, 60, 0.8], [8, 0, 0, 1, 72, 0.5]])
  phrase.start()
  run(200)
  phrase.start()
  run(300)
  phrase.stop()
  phrase.stop()
  run(9000)
  assert.deepEqual(heard.map((note) => note.slice(1)), [
    [7, 48, 0.8, true], [7, 60, 0.8, true], [7, 48, 0, false], [7, 60, 0, false], [8, 72, 0.5, true], [8, 72, 0, false],
  ])
  phrase.start()
  run(10000)
  assert.equal(heard.length, 6)
})
