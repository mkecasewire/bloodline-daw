// After building, run node tools/sound_check.mjs [--compare ../other [--save folder]].
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { wholeEngine } from './whole_engine.mjs'

// Track and clip overrides are fields in the saved project. At 120 bpm a beat is half a second.
// Live cases play 256 worklet blocks. Change or seek halfway, also a boundary for blocks of 4096.
const songs = [
  { name: 'Demo', demo: true },
  { name: 'Touching clips', seconds: 0.5, tracks: [{ clips: [{}, { start: 1 }] }] },
  { name: 'Crossing fades', tracks: [{ clips: [{ fade_out: 0.5 }, { start: 1, fade_in: 0.5 }] }] },
  { name: 'Clip gain', tracks: [{ clips: [{ gain: 0.37 }] }] },
  { name: 'Pan', tracks: [{ pan: -0.6, clips: [{ start: 0.25 }] }] },
  { name: 'Mute', tracks: [{ mute: true }, { gain: 0.2 }] },
  { name: 'Solo', tracks: [{ gain: 0.3, solo: true }, {}] },
  { name: 'Mono' },
  { name: 'Stereo', stereo: true },
  { name: 'Very short clips', tracks: [{ clips: [{ dur: 0.001 }, { start: 0.01, dur: 0.002 }] }] },
  { name: 'Cut in the middle', tracks: [{ clips: [{ start: 0.5, offset: 0.25, dur: 0.5 }] }] },
  { name: '128 tracks', seconds: 0.25, tracks: Array.from({ length: 128 }, (_, i) => ({
    gain: 1 / 128, clips: [{ start: i / 256 }],
  })) },
  { name: '44.1 kHz', rate: 44100, tracks: [{ clips: [{ start: 0.125 }] }] },
  { name: '96 kHz', rate: 96000, stereo: true },
  // Vowels back and forth in time, with the head growing by automation, through a change of tempo.
  { name: 'Vowels', project: { next_id: 10, bpm: [{ beat: 0, bpm: 120 }, { beat: 1, bpm: 90 }] }, tracks: [{
    effects: [{ id: 9, kind: 43, on: true, params: [2, 0, 1, 4, 1, 7, 60, 100, 30, 100, 0, -12, 10, 150, 0] }],
    lanes: [{ target: 9, param: 7, points: [{ beat: 0, value: 80 }, { beat: 2, value: 130 }] }],
    // A silent clip, so that the song is not over before the resonances are.
    clips: [{}, { start: 2, gain: 0 }],
  }] },
  { name: 'Harshness', live: true, project: { next_id: 1000 }, tracks: [{
    effects: [{ id: 900, kind: 45, on: true, params: [18, 3, 0.3, 200, 16000, 0, 90, 100, 100, 100, 10, 80, 1] }],
    lanes: [{ target: 900, param: 0, points: [{ beat: 0, value: 0 }, { beat: 1, value: 24 }] }],
  }] },
  // Drawn in a lane it stops, runs back and catches up; by itself it stops in every other beat. The tempo changes in between.
  { name: 'Stop and start', live: true, seconds: 3, project: { next_id: 1000, bpm: [{ beat: 0, bpm: 120 }, { beat: 1, bpm: 90 }] }, tracks: [{
    effects: [{ id: 900, kind: 57, on: true, params: [0, 0, 2, 1, 0, 2, 0, 0.1, 1, 0.5, 1.8, 100] }],
    lanes: [{ target: 900, param: 0, points: [{ beat: 0.5, value: 0 }, { beat: 0.5, value: 1 }, { beat: 1.25, value: 1 }, { beat: 1.25, value: 0 }] }],
    clips: [{}, { start: 2, gain: 0 }],
  }, {
    gain: 0.5, effects: [{ id: 901, kind: 57, on: true, params: [0, 2, 2, 1, 1, 0, 0, 0, 0, 0, 1.5, 100] }], clips: [{ start: 0.1 }, { start: 1.6 }],
  }] },
  // The three kinds, one moved by hand through zero, through a change of tempo.
  { name: 'Endless', live: true, seconds: 3, project: { next_id: 1000, bpm: [{ beat: 0, bpm: 120 }, { beat: 1, bpm: 90 }] }, tracks: [0, 1, 2].map((what) => ({
    gain: 0.4, effects: [{ id: 900 + what, kind: 61, on: true, params: [what, what, 2, 2, 4, 0, 7, 900, 40, 80] }],
    lanes: what === 2 ? [{ target: 902, param: 5, points: [{ beat: 0, value: -1 }, { beat: 2, value: 1 }] }] : [],
  })) },
  // A close choir and a loose crowd far away, whose number changes in a lane.
  { name: 'Crowd', live: true, seconds: 3, project: { next_id: 1000, bpm: [{ beat: 0, bpm: 120 }, { beat: 1, bpm: 90 }] }, tracks: [0, 1].map((loose) => ({
    gain: 0.4, effects: [{ id: 900 + loose, kind: 62, on: true, params: [16, 90 - 80 * loose, 2 - loose, 5 + 30 * loose, 60, 90, 100, 80] }],
    lanes: loose ? [{ target: 901, param: 0, points: [{ beat: 0, value: 4 }, { beat: 3, value: 32 }] }] : [],
  })) },
  { name: 'Around the head', live: true, project: { next_id: 1000 }, tracks: [{
    effects: [{ id: 900, kind: 51, on: true, params: [30, 10, 2, 60, 1, 1, 0, 0.1, 0, 90] }],
    lanes: [{ target: 900, param: 1, points: [{ beat: 0, value: -45 }, { beat: 1, value: 90 }] }],
  }] },
  { name: 'Loop', live: true, project: { loop_on: true, loop_start: 0.25, loop_end: 0.75 } },
  { name: 'Metronome', live: true, project: { metronome: true }, tracks: [{ mute: true }] },
  { name: 'Tempo and signature changes', live: true, project: {
    metronome: true, bpm: [{ beat: 0, bpm: 120 }, { beat: 0.5, bpm: 240 }, { beat: 1.5, bpm: 90, ramp: true }], beats_per_bar: [{ bar: 0, beats: 1 }, { bar: 1, beats: 2 }],
  } },
  { name: 'Clips cut at a jump of the tempo', seconds: 2, project: { bpm: [{ beat: 0, bpm: 120 }, { beat: 2, bpm: 160 }] }, tracks: [{ clips: [
    { dur: 1, tempo: 120 }, { start: 2, offset: 1, dur: 1, tempo: 120 },
  ] }] },
  { name: 'A clip through a slide of the tempo', seconds: 2, project: { bpm: [{ beat: 0, bpm: 120 }, { beat: 3, bpm: 160, ramp: true }] }, tracks: [{ clips: [{ tempo: 120, fade_out: 0.5 }] }] },
  { name: 'Resonators', live: true, project: { next_id: 1000 }, tracks: [{
    effects: [{
      id: 900, kind: 27, on: true, samples: [], plugin: null, key: 0, key_before: false, motions: [], original: null,
      params: [0, 2, 45, 0, 1.2, 45, 20, 60, ...Array.from({ length: 6 }, (_, i) => [48 + i, 0, 100, 20 * i]).flat()],
    }],
    lanes: [{ target: 900, param: 2, name: '', points: [{ beat: 0, value: 45, bend: 0 }, { beat: 1, value: 57, bend: 0 }] }],
  }] },
  // Eight echoes that move with the grid, through a change of tempo; the silent clip keeps the last ones in the song.
  { name: 'Drawn echoes', live: true, seconds: 3, project: { next_id: 1000, bpm: [{ beat: 0, bpm: 120 }, { beat: 1, bpm: 90 }] }, tracks: [{
    effects: [{ id: 900, kind: 52, on: true, params: [
      0, 6, 50, 60, ...Array.from({ length: 16 }, (_, i) => 6 * (i + 1)), ...Array.from({ length: 16 }, (_, i) => i % 2 ? 0 : 70),
      ...Array.from({ length: 16 }, (_, i) => 12 * i - 90), ...Array.from({ length: 16 }, (_, i) => 100 - 6 * i),
    ] }],
    lanes: [
      { target: 900, param: 4, points: [{ beat: 0, value: 6 }, { beat: 1.5, value: 90 }] },
      { target: 900, param: 20, points: [{ beat: 0, value: 0 }, { beat: 1, value: 100 }] },
    ],
    clips: [{}, { start: 4, gain: 0 }],
  }] },
  { name: 'Worn tape and vinyl', live: true, project: { next_id: 1000 }, tracks: [{
    effects: [{ id: 900, kind: 29, on: true, params: [2, 100, 10, 4, 60, 50, 60, 50, 0, 0.2, 30, 40, 40, 1, 100] }],
    lanes: [{ target: 900, param: 8, points: [{ beat: 0.25, value: 0 }, { beat: 0.25, value: 1 }, { beat: 0.75, value: 1 }, { beat: 0.75, value: 0 }] }],
  }] },
  { name: 'Bass and air', live: true, project: { next_id: 1000 }, tracks: [{
    effects: [{ id: 900, kind: 31, on: true, params: [80, 40, 200, 80, 3000, 60, 50, 0, 100] }],
    lanes: [{ target: 900, param: 3, points: [{ beat: 0, value: 0 }, { beat: 1, value: 100 }] }],
  }] },
  { name: 'Width', live: true, project: { next_id: 1000 }, tracks: [{
    effects: [{ id: 900, kind: 46, on: true, params: [50, 40, 30, 60, 120, 150, 20, 50, 90, 8, 12, 20000] }],
    lanes: [{ target: 900, param: 3, points: [{ beat: 0, value: 0 }, { beat: 1, value: 100 }] }],
  }] },
  // A small made-up network as the numbers of captures/shape.blood, made at another rate than the song has.
  { name: 'Amp capture', live: true, capture: [5128013, 1, 1, 44100, 1000, 1, 41, 24, 1, 2, 1, 1, 0, 2, 2, 1, 0, 0, 0, 2, 2, 0, 0, 0,
    0.9, -0.4, 0.3, 1.1, -0.2, 0.5, 0.4, -0.7, 0.6, 0.2, 0.1, -0.05, 0.8, 0.5, 0.6, -0.3, 0.2, 0.4, 0.02, 0.03,
    -0.5, 0.9, 0.3, 0.4, 0.7, -0.6, 0.1, 0.8, -0.1, 0.07, 0.3, 0.6, 0.4, 0.2, -0.3, 0.5, 0.01, -0.04, 0.6, 0.45, 1, ...Array(191).fill(0)],
  project: { next_id: 1000 }, tracks: [{
    effects: [{ id: 900, kind: 56, on: true, params: [12, 3, -4, 5, -50, -3, 80] }],
    lanes: [{ target: 900, param: 0, points: [{ beat: 0, value: -12 }, { beat: 1, value: 18 }] }],
  }] },
  { name: 'Channel strip', live: true, project: { next_id: 1000 }, tracks: [{
    effects: [{ id: 900, kind: 50, on: true, params: [80, -40, 50, 3, -4, 2, 4, 50, 1, 90, 1, 1, 1, 1, 1, 1, 0, 1, 100, 400, 2500, 9000] }],
    lanes: [{ target: 900, param: 2, points: [{ beat: 0, value: 0 }, { beat: 1, value: 100 }] }],
  }] },
  { name: 'Seek', live: true, seek: 0.5 },
  { name: 'Noise remover with automation', live: true, stereo: true, project: { next_id: 100 }, tracks: [{
    effects: [{ id: 50, kind: 41, on: true, params: [1, 18, 60, -80, 1, 7, 0, 100, ...Array(15).fill(-120)] }],
    lanes: [{ target: 50, param: 1, points: [{ beat: 0, value: 0 }, { beat: 1.5, value: 40 }] }],
  }] },
  { name: 'Noise remover, quick and taught', live: true, stereo: true, project: { next_id: 100 }, tracks: [{
    effects: [{ id: 50, kind: 41, on: true, params: [0, 30, 20, -90, 0, 7, 1, 80, ...Array(15).fill(-50)] }],
  }] },
  { name: 'Recorded instrument', seconds: 0.5, instrument: true },
  { name: 'New plan', live: true, edit: { gain: 0.2 } },
  // Kind 25: a fifth below that slides up an octave, a second voice and doubles, beside a dry track.
  { name: 'Pitch and harmony', live: true, project: { next_id: 1000 }, tracks: [{
    effects: [{ id: 900, kind: 25, on: true, params: [-7, 100, 12, 60, 0, 2, 4, 0, 0, 0, 60, 0, 0, 0, -40, 40, 0, 12, 60] }],
    lanes: [{ target: 900, param: 0, points: [{ beat: 0, value: -7 }, { beat: 1, value: 5 }] }],
  }, { gain: 0.3 }] },
  { name: 'Glue with automation', stereo: true, project: { next_id: 100 }, tracks: [{
    effects: [{ id: 50, kind: 39, on: true, params: [-30, 1, 3, 6, 3, 80, 12, 100, 1, 60] }],
    lanes: [{ target: 50, param: 0, points: [{ beat: 0, value: -40 }, { beat: 1, value: -5 }] }],
  }] },
  { name: 'Glue that follows another track', project: { next_id: 100 }, tracks: [{ clips: [{ start: 0.5 }] }, {
    effects: [{ id: 50, kind: 39, on: true, key: 100, key_before: true, params: [-30, 2, 1, 1, 0, 100, 40, 20, 0, 20] }],
  }] },
  // The second track gets the number 102 and needs the room, though it cannot be heard itself.
  { name: 'Make room with automation', live: true, stereo: true, project: { next_id: 100 }, tracks: [{
    effects: [{ id: 50, kind: 40, on: true, key: 102, key_before: true, params: [12, -45, 10, 150, 20, 12000, 0, 0, 100] }],
    lanes: [{ target: 50, param: 0, points: [{ beat: 0, value: 0 }, { beat: 1, value: 18 }] }],
  }, { mute: true, clips: [{ start: 0.5, dur: 0.4 }] }] },
  { name: 'Steady level with automation', live: true, stereo: true, seconds: 2, project: { next_id: 100 }, tracks: [{
    clips: [{ dur: 2 }],
    effects: [{ id: 50, kind: 49, on: true, params: [-20, 24, 24, 2, -45, 6, 100] }],
    lanes: [{ target: 50, param: 0, points: [{ beat: 0, value: -36 }, { beat: 2, value: -12 }] }],
  }] },
  { name: 'Steady level above another track, exported', seconds: 2, project: { next_id: 100 }, tracks: [{ gain: 0.3, clips: [{ dur: 2 }],
    effects: [{ id: 50, kind: 49, on: true, key: 102, key_before: true, params: [-30, 24, 24, 2, -60, 9, 90] }],
  }, { clips: [{ start: 0.5, dur: 1 }] }] },
  { name: 'Phase fit with automation', live: true, stereo: true, project: { next_id: 100 }, tracks: [{
    effects: [{ id: 50, kind: 53, on: true, key: 102, key_before: true, params: [0, 1.3, 2, 120, 1, 100] }],
    lanes: [
      { target: 50, param: 1, points: [{ beat: 0, value: 0 }, { beat: 1, value: 10 }] },
      { target: 50, param: 3, points: [{ beat: 0, value: 40 }, { beat: 1, value: 900 }] },
    ],
  }, { clips: [{ start: 0.5, dur: 0.4 }] }] },
  // Effect 24 with its shimmer. Lanes move the decay and the size, freeze the space and make its tail swell.
  { name: 'Space', live: true, project: { next_id: 100 }, tracks: [{
    clips: [{ dur: 0.2 }, { start: 1, dur: 0.3 }],
    effects: [{ id: 50, kind: 24, on: true, params: [2, 150, 5, 60, 1, 0, 0, 80, 40, 60, 20, 100, 30, 85, 60, 0, 40, 0] }],
    lanes: [
      { target: 50, param: 0, points: [{ beat: 0, value: 2 }, { beat: 1, value: 0.5 }] },
      { target: 50, param: 1, points: [{ beat: 0, value: 150 }, { beat: 0.3, value: 60 }] },
      { target: 50, param: 5, points: [{ beat: 0.4, value: 0 }, { beat: 0.4, value: 1 }, { beat: 0.7, value: 1 }, { beat: 0.7, value: 0 }] },
      { target: 50, param: 6, points: [{ beat: 0.9, value: 0 }, { beat: 0.9, value: 2 }] },
    ],
  }] },
  { name: 'Shifter with automation', live: true, stereo: true, project: { next_id: 100 }, tracks: [{
    effects: [{ id: 50, kind: 26, on: true, params: [0, 100, 0, 440, 0, 0, 50, 60, 20, 80, 2, 50, 0.5, 0, 0] }],
    lanes: [{ target: 50, param: 1, points: [{ beat: 0, value: -300 }, { beat: 1, value: 300 }] }],
  }] },
  { name: 'Shifter in time with a loop', live: true, project: { next_id: 100, loop_on: true, loop_start: 0.25, loop_end: 0.75 }, tracks: [{
    effects: [{ id: 50, kind: 26, on: true, params: [0, 200, 0, 440, 0, 0, 0, 0, 20, 100, 1, 100, 0.5, 4, 1] }],
  }] },
  // Effect 34 with two bands. Lanes move the drive, the kind and the mix, and add the third band.
  { name: 'Distortion', live: true, project: { next_id: 100 }, tracks: [{ clips: [{ dur: 1 }],
    effects: [{ id: 50, kind: 34, on: true, params: [1, 2, 12, 0, 0, 9000, -90, 1, 0, 100, 0, 1, 20, 20, 110, 150, 5, 20, 0, 1, 2500, 9, 18, -3, 1] }],
    lanes: [
      { target: 50, param: 0, points: [{ beat: 0, value: 1 }, { beat: 1, value: 1 }, { beat: 1, value: 2 }] },
      { target: 50, param: 1, points: [{ beat: 0, value: 2 }, { beat: 0.5, value: 2 }, { beat: 0.5, value: 11 }] },
      { target: 50, param: 9, points: [{ beat: 0, value: 100 }, { beat: 1.5, value: 0 }] },
      { target: 50, param: 17, points: [{ beat: 0, value: 0 }, { beat: 1, value: 48 }] },
    ] }] },
  // The level of a single band and of one of three jumps with the match on.
  { name: 'Distortion with levels that jump', live: true, project: { next_id: 100 }, tracks: [0, 2].map((bands) => ({ gain: 0.5, clips: [{ dur: 1 }],
    effects: [{ id: 50 + bands, kind: 34, on: true, params: [bands, 2, 12, 0, 0, 20000, -90, 1, 0, 100, 0, 1, 20, 0, 220, 150, 2, 12, 0, 1, 2500, 2, 12, 0, 1] }],
    lanes: [{ target: 50 + bands, param: bands ? 18 : 10, points: [{ beat: 0, value: -3 }, { beat: 0.5, value: -3 }, { beat: 0.5, value: 3 }] }],
  })) },
  // The tremolo of a struck bar jumps while it rings.
  { name: 'Struck with a jump of its tremolo', seconds: 1, notes: [{ id: 920, notes: [0, 2, 48, 0.8, 0] }], project: { next_id: 1000 }, tracks: [
    { instrument: { id: 930, kind: 120, on: true, params: [0, 55, 22, 50, 3.2, 40, 0, 1, 0.25, 35, 0, 4.5, 4, 0, 100, 80] }, clips: [{ sample: 920, dur: 2, tempo: 60 }],
      lanes: [{ target: 930, param: 10, points: [{ beat: 0, value: 0 }, { beat: 1, value: 0 }, { beat: 1, value: 100 }] }] },
    { gain: 0 },
  ] },
  // Resonators, a filter and two sung voices that the notes of the first track and the chords of the song play.
  { name: 'Effects played by notes', live: true, notes: [
    { id: 900, notes: [[0.31, 0.4, 57, 0.9, 0], [0.31, 0.4, 64, 0.5, 0], [0.93, 0.3, 60, 0.7, 0]].flat() },
  ], project: { next_id: 1000, chords: [{ beat: 0, length: 0.7, root: 9, kind: 1, bass: 9 }, { beat: 0.7, length: 0.4, root: 5, kind: 0, bass: 5 }] },
  tracks: [{ clips: [{ sample: 900, dur: 4, tempo: 60 }] }, ...[
    [27, [0, 1, 48, 0, 0.5, 50, 20, 100, ...[48, 55, 60, 64, 67, 72].flatMap((key) => [key, 0, 100, 0])], 1000, { chords: false, keeps: true }],
    [22, [0, 1, 300, 60, 0, 0, 1, 0, 0, 100, 3, 9, 0, 0, 10, 150], 0, { chords: true, keeps: false }],
    [25, [-12, 100, 7, 80, 0, 2, 4, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 70], 1000, undefined],
  ].map(([kind, params, key, played], i) => ({ gain: 0.4, effects: [{ id: 910 + i, kind, on: true, params, key, played }] }))] },
  // A flute that slurs, and a chord each of reeds and brass. The silent recording lasts until the last notes are over.
  { name: 'Winds and brass', seconds: 2, notes: [
    { id: 900, notes: [0, 1.1, 69, 0.8, 0, 1, 1.1, 74, 0.8, 0, 2, 1, 81, 0.8, 0] },
    { id: 901, notes: [57, 60, 64, 69].flatMap((key) => [0, 3, key, 0.8, 0]) },
  ], project: { next_id: 1000 }, tracks: [
    [900, [0, 0.65, 0.6, 0.1, 0.5, 0.25, 16, 0.35, 1]], [901, [1, 0.5, 0.5, 0.35, 0.42, 0.15, 8, 0.4, 8]], [901, [2, 0.75, 0.5, 0.35, 0.58, 0.1, 7, 0.5, 8]],
  ].map(([sample, params], i) => ({
    instrument: { id: 910 + i, kind: 115, on: true, params: [...params, 0.4, 0.03, 0.15, 0.04, 0.7, 0, 5.2, 0] }, clips: [{ sample, dur: 4, tempo: 60 }],
  })).concat({ gain: 0 }) },
  // Quick chords with sharp edges, an own list on the drawn wave with smooth ones, and noise.
  { name: 'Chip', seconds: 2, notes: [
    { id: 900, notes: [0, 1.1, 69, 0.8, 0, 1, 1.1, 74, 0.8, 0, 2, 1, 93, 0.8, 0] },
  ], project: { next_id: 1000 }, tracks: [[0, 1, 1, 0], [3, 2, 13, 1], [2, 2, 11, 0]].map((first, i) => ({
    instrument: { id: 910 + i, kind: 117, on: true, params: [...first, 0.001, 0.5, 0.8, 0.05, 0.1, 1, 1, 0, 0, 0, 0.4, 20, 6, 0.25, 4, 1,
      0, 4, 7, 12, ...Array(12).fill(0), ...Array(16).fill(15), ...Array(16).fill(0), ...Array.from({ length: 32 }, (_, k) => k >> 1)] },
    clips: [{ sample: 900, dur: 4, tempo: 60 }],
  })).concat({ gain: 0 }) },
  // A beat for every drum and cymbal of the acoustic kit, with its pair above and its room. All is over when the song ends.
  // Its name has no "drum" in it: the clip of a recording called so begins with a stretch mode that notes cannot have.
  { name: 'Acoustic kit', seconds: 4, notes: [
    { id: 920, notes: [35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 55, 57, 59].flatMap((key, i) => [i / 8, 0.1, key, 0.8, 0]) },
  ], project: { next_id: 1000 }, tracks: [
    { instrument: { id: 930, kind: 118, on: true, params: [0, 0.7, 0.6, 0.5, 0.46, 1, 0, 0.15, 1, 0.3, 0.5, 0.9, 0.7, 0.6, 0.3, 0.7,
      0, 0.5, 0.7, 0, 0.35, 0.7, 0, 0.9, 0.7, 0, 0.6, 0.7, 0, 0.6, 0.7, 0, 0.6, 0.7] }, clips: [{ sample: 920, dur: 8, tempo: 60 }] },
    { gain: 0 },
  ] },
  // One instrument of each family of blood-sound, with notes that overlap and a setting that moves.
  { name: 'Families of blood-sound', live: true, seconds: 2, notes: [
    { id: 920, notes: [0.03, 0.9, 60, 0.8, 0, 0.51, 0.7, 64, 0.5, 0, 1.27, 1.1, 67, 0.9, 0] },
  ], project: { next_id: 1000 }, tracks: [[142, 1, 14], [143, 3, 15], [144, 0, 15], [145, 0, 14], [146, 0, 10], [147, 0, 16], [148, 0, 29]].map(([kind, chosen, controls]) => ({
    gain: 0.3, instrument: { id: 800 + kind, kind, on: true, params: [chosen, 0.5, 0.2, ...Array(controls - 1).fill(0)] }, clips: [{ sample: 920, dur: 4, tempo: 60 }],
    lanes: [{ target: 800 + kind, param: 2, points: [{ beat: 0, value: -0.5 }, { beat: 2, value: 1 }] }],
  })).concat({ gain: 0 }) },
  { name: 'Live tuning with automation', live: true, stereo: true, project: { next_id: 100 }, tracks: [{
    effects: [{ id: 50, kind: 35, on: true, params: [0, 0, 0, 100, 0, 0, 0, 100, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] }],
    lanes: [{ target: 50, param: 6, points: [{ beat: 0, value: -5 }, { beat: 1, value: 5 }] }],
  }] },
  // The last wave comes after the end of the first clip, so a silent one keeps it within the song.
  { name: 'Live tuning in an export', tracks: [{
    clips: [{ dur: 0.75 }, { start: 1.5, dur: 0.25, gain: 0 }],
    effects: [{ id: 50, kind: 35, on: true, params: [2, 0, 30, 100, 0, 50, 3, 80, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] }],
  }], project: { next_id: 100 } },
  { name: 'Doubler with automation', live: true, stereo: true, project: { next_id: 100 }, tracks: [{
    effects: [{ id: 50, kind: 42, on: true, params: [5, 12, 20, 15, 80, 60, 9000, 60, 120, 3, 0.5] }],
    lanes: [{ target: 50, param: 3, points: [{ beat: 0, value: 0 }, { beat: 1, value: 40 }] }],
  }] },
  // Three ranges. A limiter in one looks ahead, so the others wait for it.
  { name: 'Split with a late effect and automation', live: true, stereo: true, project: { next_id: 100 }, tracks: [{
    effects: [
      { id: 50, kind: 55, on: true, params: [1, 3, 300, 3000, 8000, 0, 0, 0, 0, -3, -50, 0, 0, 0, 50, 0, 0, 0, 0, 0, 0] },
      { id: 51, kind: 5, on: true, branch: 1, params: [-20, 100] },
      { id: 52, kind: 3, on: true, branch: 3, params: [0.1, 40, 100, 8000, 0, 30] },
    ],
    lanes: [{ target: 50, param: 5, points: [{ beat: 0, value: 0 }, { beat: 1, value: -20 }] }],
  }] },
  { name: 'Doubler in a loop', live: true, project: { next_id: 100, loop_on: true, loop_start: 0.25, loop_end: 0.75 }, tracks: [{
    effects: [{ id: 50, kind: 42, on: true, params: [8, 10, 20, 25, 100, 80, 9000, 100, 120, 3, 1] }],
  }] },
]

export const db = (value) => 20 * Math.log10(value)

/** Compare stereo Float32 channels, zero-padding unequal tails for the error measurements. */
export function compare(before, after) {
  const frames = Math.max(before[0].length, after[0].length)
  const length = after[0].length - before[0].length
  let first = null, invalid = null, peak = 0, sum = 0, squares = 0
  for (let i = 0; i < frames; i++) {
    for (let ch = 0; ch < 2; ch++) {
      const a = before[ch][i], b = after[ch][i]
      const delta = Math.abs((b ?? 0) - (a ?? 0))
      if (!Number.isFinite(delta)) invalid ??= i
      if (!Object.is(a, b) || invalid !== null) first ??= i
      peak = Math.max(peak, delta)
      sum += delta
      squares += delta * delta
    }
  }
  const count = 2 * frames || 1
  return { equal: first === null, first, invalid, peak, mean: sum / count, rms: Math.sqrt(squares / count), length }
}

async function build(root) {
  const load = (file) => import(pathToFileURL(join(root, 'web', file)))
  const compile = async (file) => WebAssembly.compile(await readFile(join(root, 'dist', file)))
  const [app, engine, wasm, { Engine }, wav] = await Promise.all([
    compile('app.wasm'), WebAssembly.compile(wholeEngine(join(root, 'dist'))), load('wasm.js'), load('engine.js'), load('wav.js'),
  ])
  return { app, engine, wasm, Engine, wav }
}

class Unsupported extends Error {}

function audio(song, rate) {
  const frames = Math.round(rate * (song.seconds ?? 1))
  const tone = (hz) => Float32Array.from({ length: frames }, (_, i) => 0.4 * Math.cos(2 * Math.PI * hz * i / rate))
  return song.stereo ? [tone(173), tone(311)] : [tone(173)]
}

// An SFZ instrument as songs saved it with 13 settings: two loudnesses with a filter, an LFO, a slider and the pitch envelope.
function instrument(id, sample) {
  const zone = (soft, loud, cutoff) => [
    0, 0, 127, soft, loud, 60, 0, 100, 0, 0, 2, 0.05, 0.4, 1, 0, 1, 2, 0, 0.01, 0, 0.1, 0.5, 0.2, 0, 0, 1, 0, 0, 1, cutoff, 6, 1200, 0, 0.1, 0, 0, 1, 0,
    -1, 7, 8, 300, 12, 0.2, 20, 6, 24, 40, 100, 1, 101, 4, 103, 2400, ...Array(22).fill(0),
  ]
  const settings = [0, 1, 1, 0.5, 0, 0.3, ...Array(7).fill(0)]
  return { id, kind: 110, on: true, samples: [sample], params: [...settings, ...zone(0, 63, 900), ...zone(64, 127, 2500)] }
}

function arrange(project, song) {
  if (song.demo) {
    // Four bars where all four voices play. The full demo would exceed ten seconds.
    project.clips = project.clips.filter((c) => c.start >= 32 && c.start < 48)
    for (const c of project.clips) c.start -= 32
    return
  }
  const [track] = project.tracks, [clip] = project.clips
  Object.assign(project, { bpm: 120, tracks: [], clips: [] }, song.project)
  for (const { clips = [{}], ...settings } of song.tracks ?? [{}]) {
    const id = project.next_id++
    project.tracks.push({ ...track, ...settings, id })
    for (const edits of clips) project.clips.push({ ...clip, ...edits, id: project.next_id++, track: id })
  }
}

function prepare({ app, engine, wasm }, song) {
  const x = wasm.instantiate(app)
  if (!x.app_load || !x.app_plan || (song.demo && !x.app_demo)) throw new Unsupported('missing app export')
  const h = x.open_surface(1440, 900, 0)
  assert(h, 'cannot open the app')
  const rate = song.rate
  const samples = new Map()
  const text = new TextEncoder()

  function add(name, channels, own = rate) {
    const id = wasm.lend(x, [text.encode(name)], (p, n) =>
      x.app_import_begin(h, p, n, own, channels.length, channels[0].length))
    if (!id) throw new Unsupported('sample refused')
    for (const { parts } of wasm.chunks(channels)) {
      const [l, r = l] = parts
      if (!wasm.lend(x, [l, r], (...args) => x.app_import_feed(h, id, ...args))) throw new Unsupported('feed refused')
    }
    samples.set(id, channels)
    return id
  }

  function load(saved) {
    const json = text.encode(JSON.stringify(saved))
    if (!wasm.lend(x, [json], (p, n) => x.app_load(h, p, n))) throw new Unsupported('app_load refused the song')
    // A material of zero asks for a whole plan in the newer API.
    const plan = wasm.pull(x, Float64Array, (p, n) => x.app_plan.length === 4
      ? x.app_plan(h, 0, p, n) : x.app_plan(h, p, n))
    if (!plan.length) throw new Unsupported('no plan')
    return plan
  }

  try {
    if (song.demo) {
      const source = wasm.instantiate(engine)
      const ids = ['Drums', 'Bass', 'Chords', 'Lead'].map((name, i) => add(name, wasm.demoLoop(source, i, 112, rate)))
      if (!wasm.lend(x, [Uint32Array.from(ids)], (p, n) => x.app_demo(h, p, n))) throw new Unsupported('demo refused')
    } else if (!x.app_import_end(h, add(song.name, audio(song, rate)), -1, -1)) {
      throw new Unsupported('import refused')
    }
    const capture = song.capture && add('Capture', [Float32Array.from(song.capture)], 65535)
    const bytes = wasm.pull(x, Uint8Array, (p, n) => x.app_save(h, p, n))
    const saved = JSON.parse(new TextDecoder().decode(bytes))
    arrange(saved.project, song)
    if (capture) saved.project.tracks[0].effects[0].samples = [capture]
    if (song.notes) saved.notes = song.notes
    if (song.instrument) {
      const { project } = saved, [track] = project.tracks, [clip] = project.clips
      track.instrument = instrument(project.next_id++, clip.sample)
      // Start, length, key, velocity and mute of each note.
      saved.notes = [{ id: 900, notes: [[0, 1, 60, 0.3, 0], [0.5, 1, 72, 0.9, 0], [1, 0.5, 48, 0.6, 0]].flat() }]
      Object.assign(clip, { sample: 900, dur: 2, tempo: 60 })
    }
    const plan = load(saved)
    let edit
    if (song.edit) {
      Object.assign(saved.project.clips[0], song.edit)
      edit = load(saved)
    }
    return { plan, edit, samples }
  } finally {
    x.close_surface(h)
  }
}

function stereo(frames) {
  return [new Float32Array(frames), new Float32Array(frames)]
}

// The default is the actual export, or 128-frame worklet playback for transport cases.
// For the block-size test, drive the same engine directly with the corresponding plan.
// `length` is that of the export, which goes on until the last sound has rung out.
async function render(build, song, { plan, edit, samples }, block, length) {
  const { engine, wasm, Engine, wav } = build
  const e = new Engine(engine, song.rate)
  try {
    for (const [id, channels] of samples) {
      assert(e.begin(id, channels.length, channels[0].length))
      for (const { at, parts } of wasm.chunks(channels)) assert(e.write(id, at, parts))
    }
    const frames = length ?? (song.live ? 32768 : Math.round(wasm.planSeconds(plan) * song.rate))
    assert(frames > 0 && frames <= 10 * song.rate, 'song outside the ten-second limit')
    if (!song.live && !block) {
      const mix = await wav.renderMix(e, plan, song.rate)
      const out = stereo(mix.frames)
      let at = 0
      for (const [left, right] of mix.blocks) {
        out[0].set(left, at)
        out[1].set(right, at)
        at += left.length
      }
      assert.equal(at, mix.frames)
      return out
    }

    assert.equal(e.plan(song.live ? plan : wasm.mixPlan(plan)), 0)
    assert(e.x.bl_play(e.handle, 0))
    const out = stereo(frames)
    for (let at = 0; at < frames;) {
      if (at === 16384) {
        if (song.seek !== undefined) assert(e.x.bl_seek(e.handle, song.seek))
        if (edit) assert.equal(e.plan(edit), 0)
      }
      const count = Math.min(block ?? 128, frames - at)
      e.render(count)
      out[0].set(e.left, at)
      out[1].set(e.right, at)
      at += count
    }
    return out
  } finally {
    e.x.bl_close(e.handle)
  }
}

async function save(folder, name, rate, before, after, oldWav, newWav) {
  const frames = Math.max(before[0].length, after[0].length)
  const diff = stereo(frames)
  let peak = 1
  for (let ch = 0; ch < 2; ch++) {
    for (let i = 0; i < frames; i++) {
      const a = before[ch][i] ?? 0, b = after[ch][i] ?? 0
      diff[ch][i] = b - a
      peak = Math.max(peak, Math.abs(a), Math.abs(b), Math.abs(b - a))
    }
  }
  // A common scale preserves relative levels even if one mix exceeds full scale.
  for (const [label, pair, wav] of [['other', before, oldWav], ['current', after, newWav], ['difference', diff, newWav]]) {
    const parts = await wav.encodeWav({ blocks: [pair], frames: pair[0].length, peak }, rate)
    await writeFile(join(folder, `${name}-${label}.wav`), Buffer.concat(parts))
  }
}

function row(song, result, status) {
  const { first } = result
  if (result.invalid !== null) status = `Non-finite at frame ${result.invalid}`
  const when = first === null ? '—' : `${(first / song.rate).toFixed(7)} s (frame ${first})`
  const level = (x) => x === 0 ? '−∞' : db(x).toFixed(3)
  const levels = result.invalid === null ? [result.peak, result.mean, result.rms].map(level) : ['—', '—', '—']
  console.log(`| ${song.name} | ${status} | ${when} | ${levels.join(' | ')} | ${result.length} |`)
}

async function main() {
  const { values } = parseArgs({ options: { compare: { type: 'string' }, save: { type: 'string' } } })
  if (values.save && !values.compare) throw Error('--save requires --compare')
  const current = await build(fileURLToPath(new URL('..', import.meta.url)))
  const other = values.compare && await build(values.compare)
  if (values.save) await mkdir(values.save, { recursive: true })
  let skipped = 0
  console.log('| Song | Result | First change | Peak dBFS | Mean absolute dBFS | RMS dBFS | Δ frames |')
  console.log('|---|---|---|---:|---:|---:|---:|')
  for (const song of songs.map((data) => ({ rate: 48000, ...data }))) {
    const prepared = prepare(current, song)
    const after = await render(current, song, prepared)
    if (other) {
      let old
      try {
        old = prepare(other, song)
      } catch (err) {
        if (!(err instanceof Unsupported)) throw err
        skipped++
        if (!after.every((channel) => channel.every(Number.isFinite))) {
          process.exitCode = 1
          console.error(`${song.name}: current build produced non-finite audio`)
        }
        console.log(`| ${song.name} | Skipped: ${err.message} | | | | | |`)
        continue
      }
      const before = await render(other, song, old)
      const result = compare(before, after)
      row(song, result, result.equal ? 'Bit-identical' : 'Changed')
      if (result.invalid !== null || result.length) process.exitCode = 1
      if (values.save && result.invalid === null) await save(values.save, song.name, song.rate, before, after, other.wav, current.wav)
    } else {
      const repeat = compare(after, await render(current, song, prepare(current, song)))
      let equal = repeat.equal
      if (!equal) {
        process.exitCode = 1
        row(song, repeat, 'Repeat failed')
      }
      for (const block of [64, 128, 4096]) {
        const result = compare(after, await render(current, song, prepared, block, after[0].length))
        if (result.equal) continue
        equal = false
        const failed = result.invalid !== null || result.length || result.peak > 1e-6
        if (failed) process.exitCode = 1
        row(song, result, `${block} frames ${failed ? 'failed' : 'within limit'}`)
      }
      if (equal) row(song, repeat, 'Bit-identical')
    }
  }
  console.log(`\n${songs.length - skipped} songs checked, ${skipped} skipped.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
