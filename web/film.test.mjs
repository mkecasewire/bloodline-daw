import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { fitWindow, importSound, rememberRate } from './film.js'
import { hasRoom } from './video-store.js'
import { createVideo } from './video.js'
import { instantiate, lend, pull } from './wasm.js'

test('a video is kept only if as much room is left for the songs', () => {
  assert.equal(hasRoom(100, { usage: 50, quota: 250 }), true)
  assert.equal(hasRoom(101, { usage: 50, quota: 250 }), false)
  assert.equal(hasRoom(1, {}), false)
  assert.equal(hasRoom(1), false)
})

test('the window can always be reached and moved', () => {
  const page = { width: 1000, height: 700 }
  assert.deepEqual(fitWindow({ x: 100, y: 90, w: 360 }, 300, page), { x: 100, y: 90, w: 360 })
  assert.deepEqual(fitWindow({ x: 5000, y: 5000, w: 5000 }, 300, page), { x: 960, y: 660, w: 968 })
  assert.deepEqual(fitWindow({ x: -5000, y: -5, w: 10 }, 300, page), { x: -160, y: 0, w: 200 })
})

test('the picture stays with the song through a jump, a loop and a new tempo', (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const element = Object.assign(new EventTarget(), {
    readyState: 4, duration: 60, videoWidth: 320, currentTime: 0, paused: true, seeking: false, playbackRate: 1,
    play: async () => { element.paused = false },
    pause: () => { element.paused = true },
    removeAttribute() {},
    load() {},
  })
  const player = createVideo({ element, onProblem: assert.fail })
  player.open(new Blob())
  let position = 0
  const play = (offset) => {
    for (let i = 0; i < 30; i++) {
      player.follow({ position, playing: true, at: now })
      assert.ok(Math.abs(element.currentTime - (position - offset)) < 0.05, `${element.currentTime} at ${position}`)
      now += 1000 / 30
      position += 1 / 30
      element.currentTime += element.playbackRate / 30
    }
  }
  try {
    play(0)
    position = 20
    play(0)
    position = 4
    play(0)
    // Bar 2 of a song at 120, then at 60: the same place in the song is later, and so is the start of the video.
    position = 10
    player.setOffset(2)
    play(2)
    position *= 2
    player.setOffset(4)
    play(4)
  } finally {
    player.close()
  }
})

test('a video has its frame rate again after a reload, and another video its own', () => {
  const kept = new Map()
  const settings = { get: (name) => kept.get(name), set: (name, value) => kept.set(name, structuredClone(value)) }
  let fps = 24
  let show = rememberRate(settings, (value) => { fps = value })
  show('a/1', fps)
  fps = 25
  show('a/1', fps)
  show('b/2', fps)
  assert.equal(fps, 24)
  fps = 24
  show = rememberRate(settings, (value) => { fps = value })
  show('', fps)
  show('a/1', fps)
  assert.equal(fps, 25)
})

test('the sound of a video that is put on a track twice is one recording', async () => {
  const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url))))
  const handle = x.open_surface(1440, 900, 0)
  const text = (value) => new TextEncoder().encode(value)
  const sound = { rate: 48000, channels: [Float32Array.from({ length: 48000 }, (_, i) => Math.sin(i / 20) / 2)] }
  const kept = []
  const song = {
    async add(name, { rate, channels: [side] }) {
      const id = lend(x, [text(name)], (ptr, n) => x.app_import_begin(handle, ptr, n, rate, 1, side.length))
      assert(lend(x, [side, side], (...slices) => x.app_import_feed(handle, id, ...slices)))
      return id
    },
    twin: async (id) => x.app_sampled_twin(handle, id, 0) || undefined,
    drop: (id) => assert(x.app_import_cancel(handle, id)),
    keep: async (id) => { kept.push(id) },
  }
  const place = (id) => !!x.app_video_sound(handle, id)
  const saved = () => JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.app_save(handle, ptr, n))))
  // Without a video there is no place, and nothing stays behind.
  await assert.rejects(importSound(song, 'Film', sound, place), /no room/)
  assert.equal(saved().samples.length, 0)
  assert(lend(x, [text('Film.mp4')], (ptr, n) => x.app_video_put(handle, ptr, n, 1000)))
  assert.equal(await importSound(song, 'Film', sound, place), false)
  assert.equal(await importSound(song, 'Film', sound, place), true)
  const { samples, project } = saved()
  assert.deepEqual(samples.map(({ id }) => id), kept)
  assert.deepEqual(project.clips.map(({ sample }) => sample), [kept[0], kept[0]])
})
