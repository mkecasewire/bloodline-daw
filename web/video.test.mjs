import assert from 'node:assert/strict'
import { resolveObjectURL } from 'node:buffer'
import { test } from 'node:test'
import { createVideo, extractAudio, nextPictureCut, pictureCache, pictureCut, pictureTiles, videoStep } from './video.js'

const video = { currentTime: 1, duration: 10, paused: false, seeking: false }
const report = (position, playing = true) => ({ position, playing, at: 1000 })

test('uses the age of a playing report, but holds the exact stopped frame', () => {
  assert.deepEqual(videoStep(report(1), 1200, 0, video), { play: true, seek: 1.2, rate: 1 })
  assert.deepEqual(videoStep(report(1.001, false), 1200, 0, video), { play: false, seek: 1.001, rate: 1 })
  assert.equal(videoStep(report(1.001, false), 1300, 0, video, { held: 1.001 }).seek, null)
})

test('holds either end outside the picture and catches up when the song enters it', () => {
  assert.deepEqual(videoStep(report(1), 1000, 2, video), { play: false, seek: 0, rate: 1 })
  assert.deepEqual(videoStep(report(3), 1000, 2, video), { play: true, seek: null, rate: 1 })
  assert.deepEqual(videoStep(report(1), 1000, -2, video), { play: true, seek: 3, rate: 1 })
  assert.deepEqual(videoStep(report(8), 1000, -2, video), { play: false, seek: 10, rate: 1 })
  assert.deepEqual(videoStep(report(20), 1000, 0, video), { play: false, seek: 10, rate: 1 })
})

test('every step by one frame aims inside the frame, whose beginning a file rounds to milliseconds', () => {
  for (const fps of [24000 / 1001, 24, 25, 30000 / 1001, 30, 60]) {
    for (let frame = 0; frame < 9 * fps; frame++) {
      const { seek } = videoStep({ position: 2 + frame / fps, playing: false, at: 0, fps }, 0, 2, video)
      const begin = (n) => Math.round(1000 * n / fps) / 1000
      assert.ok(seek >= begin(frame) && seek < begin(frame + 1), `frame ${frame} at ${fps}: ${seek}`)
    }
  }
  assert.equal(videoStep({ ...report(12, false), fps: 24 }, 1000, 0, video).seek, 10)
  assert.equal(videoStep({ ...report(1, false), fps: 24 }, 1000, 2, video).seek, 0)
})

test('corrects small drift in both directions without a seek', () => {
  for (const delta of [-0.04, -0.01, 0.01, 0.04]) {
    const { rate, seek } = videoStep(report(1 + delta), 1000, 0, video)
    assert.equal(seek, null)
    assert.ok(rate >= 0.95 && rate <= 1.05 && (rate - 1) * delta > 0)
  }
})

test('a video clock running 0.1% fast stays close for ten minutes without jumps', () => {
  const clock = { ...video, duration: 900, currentTime: 0 }
  for (let i = 0; i < 600 * 30; i++) {
    const position = i / 30
    const { play, rate, seek } = videoStep(report(position), 1000, 0, clock)
    assert.ok(play && seek === null)
    assert.ok(Math.abs(clock.currentTime - position) < 0.004)
    clock.currentTime += (rate * 1.001) / 30
  }
})

test('recovers from a stall, a forward jump and a loop back across the start', () => {
  const clock = { ...video }
  for (const position of [1.2, 7, 0]) {
    const step = videoStep(report(position), 1000, 0, clock)
    assert.deepEqual(step, { play: true, rate: 1, seek: position })
    clock.currentTime = position
    assert.equal(videoStep(report(position), 1000, 0, clock).seek, null)
  }
})

test('a slow seek allows for decoding time only while playing', () => {
  const lag = 0.09
  const jump = videoStep(report(5), 1000, 0, video, { seekLead: lag })
  assert.equal(jump.seek, 5.09)
  const after = { ...video, currentTime: jump.seek }
  assert.deepEqual(videoStep(report(5), 1090, 0, after, { seekLead: lag }), { play: true, rate: 1, seek: null })
  assert.equal(videoStep(report(5, false), 1090, 0, after, { seekLead: lag }).seek, 5)
  assert.equal(videoStep(report(9.99), 1000, 0, video, { seekLead: lag }).seek, 9.99)
})

test('a short clock stall recovers within half a second without another seek', () => {
  const clock = { ...video, currentTime: 0.881 }
  for (let i = 0; i < 15; i++) {
    const { rate, seek } = videoStep(report(1), 1000 + i * 1000 / 30, 0, clock)
    assert.equal(seek, null)
    clock.currentTime += rate / 30
  }
  assert.ok(Math.abs(clock.currentTime - 1.5) < 0.04)
})

test('a decoder still frozen after a jump gets more startup time on retry', () => {
  const step = videoStep(report(1), 1250, 0, video, { ended: 1030, seekLead: 0.05 })
  assert.equal(step.seek, 1.4)
})

test('a slow clock after a seek can catch up without restarting the decoder', () => {
  const clock = { ...video, currentTime: 0.9 }
  for (let i = 0; i < 15; i++) {
    const { rate, seek } = videoStep(report(1), 1000 + i * 1000 / 30, 0, clock, { ended: 1000 })
    assert.equal(seek, null)
    clock.currentTime += rate / 30
  }
  assert.ok(Math.abs(clock.currentTime - 1.5) < 0.04)
  // A new loop still wins during that grace period.
  assert.equal(videoStep(report(0), 1000, 0, clock, { ended: 990 }).seek, 0)
})

test('a picture that lands early waits for the song unless the song has jumped further back', () => {
  const lastSeek = { ended: 990, seekLead: 1 }
  const early = { ...video, currentTime: 5.8 }
  assert.deepEqual(videoStep(report(5), 1000, 0, early, lastSeek), { play: true, rate: 0, seek: null })
  assert.ok(videoStep(report(5), 1700, 0, early, lastSeek).rate > 0)
  assert.equal(videoStep(report(4), 1000, 0, early, lastSeek).seek, 5)
})

class Picture extends EventTarget {
  readyState = 0
  duration = 10
  videoWidth = 320
  paused = true
  seeking = false
  seeks = []
  time = 0

  get currentTime() {
    return this.time
  }

  set currentTime(time) {
    this.seeks.push(time)
    this.seeking = true
  }

  finishSeek() {
    this.time = this.seeks.at(-1)
    this.seeking = false
    this.dispatchEvent(new Event('seeked'))
  }

  async play() {
    this.paused = false
  }

  pause() {
    this.paused = true
  }

  removeAttribute(key) {
    delete this[key]
  }

  load() {
    this.readyState = 0
  }
}

test('a fast drag only seeks to the first and last positions, even without a final tick', () => {
  const element = new Picture()
  const player = createVideo({ element, onProblem: assert.fail })
  player.open(new Blob())
  try {
    player.follow(report(1, false))
    assert.deepEqual(element.seeks, [])
    element.readyState = 1
    element.dispatchEvent(new Event('loadedmetadata'))
    for (let i = 101; i <= 350; i++) player.follow(report(i / 100, false))
    assert.deepEqual(element.seeks, [1])
    element.finishSeek()
    element.finishSeek()
    assert.deepEqual(element.seeks, [1, 3.5])
    player.setOffset(-1)
    assert.deepEqual(element.seeks, [1, 3.5, 4.5])
  } finally {
    player.close()
  }
})

test('stopping mid-jump pauses immediately and lands exactly on the final frame', () => {
  const element = new Picture()
  const player = createVideo({ element, onProblem: assert.fail })
  player.open(new Blob())
  try {
    element.readyState = 4
    player.follow({ position: 7, playing: true, at: performance.now() })
    assert.equal(element.paused, false)
    assert.ok(element.seeking)
    player.follow(report(2.125, false))
    assert.equal(element.paused, true)
    assert.equal(element.seeks.length, 1)
    element.finishSeek()
    element.finishSeek()
    assert.equal(element.currentTime, 2.125)
    assert.equal(element.playbackRate, 1)
  } finally {
    player.close()
  }
})

for (const latency of [360, 500, 800]) {
  test(`a decoder that needs ${latency} ms per seek catches up with the song after a jump`, (t) => {
    let now = 0
    t.mock.method(performance, 'now', () => now)
    const element = new Picture()
    element.duration = 60
    element.readyState = 4
    const player = createVideo({ element, onProblem: assert.fail })
    player.open(new Blob())
    try {
      let left = 0
      for (; now < 10000; now += 10) {
        const position = 20 + now / 1000
        if (element.seeking) {
          left -= 10
          if (left <= 0) element.finishSeek()
        } else {
          element.time += element.playbackRate / 100
        }
        const before = element.seeks.length
        if (now % 30 === 0) player.follow({ position, playing: true, at: now })
        if (element.seeks.length > before || left <= 0) left = latency
        if (now > 3000) assert.ok(Math.abs(element.time - position) < 0.12)
      }
      assert.ok(element.seeks.length <= 3, `${element.seeks.length} seeks`)
    } finally {
      player.close()
    }
  })
}

test('a recording without a stored length opens once the browser finds its end', () => {
  const element = new Picture()
  element.duration = Infinity
  const player = createVideo({ element, onProblem: assert.fail })
  player.open(new Blob())
  try {
    element.readyState = 1
    element.dispatchEvent(new Event('loadedmetadata'))
    assert.ok(element.seeks[0] > 1e9)
    element.duration = 4
    player.follow(report(1, false))
    element.finishSeek()
    element.finishSeek()
    assert.equal(element.currentTime, 1)
  } finally {
    player.close()
  }
})

test('blocked playback keeps the file, says so once, and tries again on the next play', async () => {
  const element = new Picture()
  const problems = []
  const player = createVideo({ element, onProblem: (message) => problems.push(message) })
  const file = new Blob()
  file.name = 'good.webm'
  player.open(file)
  try {
    element.readyState = 4
    element.play = async () => {
      throw new DOMException('no', 'NotAllowedError')
    }
    for (let i = 0; i < 3; i++) {
      player.follow(report(1))
      await new Promise(setImmediate)
    }
    assert.equal(problems.length, 1)
    assert.match(problems[0], /Could not start “good\.webm”/)
    assert.ok(element.src)
    delete element.play
    player.follow(report(1, false))
    player.follow({ position: 1, playing: true, at: performance.now() })
    assert.equal(element.paused, false)
  } finally {
    player.close()
  }
})

test('opening another file, failure and close release the source and its listeners', () => {
  const element = new Picture()
  const problems = []
  const player = createVideo({ element, onProblem: (message) => problems.push(message) })
  player.open(new Blob())
  const first = element.src
  assert.ok(element.muted && element.playsInline)
  const second = new Blob()
  second.name = 'broken.webm'
  player.open(second)
  assert.equal(resolveObjectURL(first), undefined)
  const next = element.src
  assert.ok(resolveObjectURL(next))
  element.dispatchEvent(new Event('error'))
  assert.equal(element.src, undefined)
  assert.equal(resolveObjectURL(next), undefined)
  player.close()
  element.dispatchEvent(new Event('error'))
  assert.equal(problems.length, 1)
  assert.match(problems[0], /broken\.webm/)
})

test('rejects large audio extractions before reading the file', async () => {
  let read = false
  const file = { name: 'long.mov', size: 129 * 2 ** 20, arrayBuffer: () => (read = true) }
  await assert.rejects(extractAudio(file), /long.mov.*128 MiB/)
  assert.equal(read, false)
})

test('a synthetic video cut is located to one picture at fractional and whole frame rates, a fade is ignored', async () => {
  const pixels = (level) => new Uint8ClampedArray(72 * 40 * 4).fill(level)
  for (const fps of [24000 / 1001, 30000 / 1001, 60]) {
    const first = Math.floor(fps)
    const cut = Math.round(1.23 * fps)
    const found = await pictureCut(first, Math.floor(1.5 * fps), (frame) => pixels(frame < cut ? 18 : 210))
    assert.ok(Math.abs(found - cut) <= 1)
  }
  assert.equal(await pictureCut(0, 15, (frame) => pixels(frame * 16)), null)
})

test('a video starting before the song shows its later pictures, with the last one clipped to duration', () => {
  assert.deepEqual(pictureTiles([2, 3, 4], -144, 3.5, 30), [
    { x: 0, width: 72, frame: 60 }, { x: 72, width: 36, frame: 90 },
  ])
  assert.deepEqual(pictureTiles([-0.5, 0.5], 36, 4, 30), [{ x: 36, width: 36, frame: 0 }])
})

test('an hour of thumbnails stays below 3 MiB of retained pixel data', () => {
  const cache = pictureCache()
  for (let i = 0; i < 3600; i++) cache.keep(i * 30, { frame: i * 30 })
  assert.ok(cache.size * 72 * 40 * 4 < 3 * 1024 * 1024)
  assert.equal(cache.get(0), undefined)
  assert.equal(cache.get(3599 * 30).frame, 3599 * 30)
})

test('next cut searches beyond the view before taking the end, reuses checked intervals and cancels stale jobs', async () => {
  const cuts = new Set([9])
  const checked = new Set([0, 12])
  const reader = {
    fps: 24,
    read(frame) {
      assert.ok(frame >= 24)
      return new Uint8ClampedArray(72 * 40 * 4).fill(frame < 41 ? 18 : 210)
    },
  }
  const seek = (from, current = () => true) => nextPictureCut(reader, 9, from, cuts, checked, current, () => {})
  assert.deepEqual(await seek(0.1), Float64Array.of(-1.1, 41 / 24, 9))
  assert.equal(await seek(2, () => false), null)
  assert.deepEqual(await seek(2), Float64Array.of(-3, 41 / 24, 9))
})
