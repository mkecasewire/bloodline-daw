// The modules of their own that work on whole recordings: what tools/fuzz/targets.mjs calls in them, as for the engine.
// `calls` names the kind of each argument, `opens` what gives a handle of which kind, and `closes` what frees it.
// `chains` are calls in the order in which the page's workers make them. They get random numbers, so that lengths fit together.
// `limit` is the memory in bytes that a module may need, if 128 MB are not enough.

import { readFileSync } from 'node:fs'

// `sound` is audio and `side` the right side of it, or nothing for mono. A `length` is the frames that a job makes room for.
const STEREO = ['sound', 'side']
const OUT = ['out', 'side']

/** What a sound is like; see `SHAPES` in targets.mjs. The last ones are silent, far too loud, or no sound at all. */
const LIKE = ['noise', 'tone', 'tone', 'hits', 'hits', 'loud', 'huge', '0', '1', '-0', '1e-45', '1e-30', '3.4e38', 'NaN', 'Infinity']
const LENGTHS = [1, 2, 3, 100, 1024, 4096, 8000, 48000, 48000, 96000]
const RATES = [8000, 8000, 11025, 44100, 48000, 48000, 96000, 192000]
/** More room than any of these results needs. */
const ROOM = '200000*0'

/** A sound of `n` frames as left and right side, or with nothing on the right. */
function sound(r, n, stereo = r.chance(0.5)) {
  const left = `${n}*${r.pick(LIKE)}`
  return `${left} ${stereo ? r.pick([left, `${n}*${r.pick(LIKE)}`]) : '[]'}`
}

/** Calls of `name` that give a job `n` frames, in up to three pieces. */
function feed(r, name, n, stereo = r.chance(0.5)) {
  const pieces = r.chance(0.5) || n < 3 ? [n] : [1, Math.floor(n / 2), n - 1 - Math.floor(n / 2)].filter(Boolean)
  return pieces.map((size) => `${name} @ ${sound(r, size, stereo)}`)
}

const times = (count, ...calls) => Array.from({ length: count }, () => calls).flat()
const numbers = (list) => `[${list.join(',')}]`
/** Pairs of seconds, rising in both. */
function pairs(r) {
  const list = [0, 0]
  for (let left = 1 + r.below(4); left > 0; left--) {
    const step = r.pick([0.001, 0.05, 0.3, 1])
    list.push(list.at(-2) + step, list.at(-2) + step * r.pick([0.25, 0.7, 1, 1, 1.6, 4]))
  }
  return numbers(list)
}

/** How many numbers describe a sound in `alike/`. With another count every call is refused. */
export const SIZE = Number(readFileSync(new URL('../../alike/alike.blood', import.meta.url), 'utf8').match(/pub const FEATURES: u64 = (\d+)/)[1])

export const SOUNDS = {
  lab: {
    calls: {
      lab_part: ['method', 'method', 'method', 'method', 'method', 'method', 'method', 'id', 'bpm', 'rate', 'method'],
      lab_notes: ['numbers', 'method', 'numbers', 'beats', 'bpm', 'rate'],
      lab_run: ['job', 'piece'],
      lab_read: ['job', ...OUT],
      lab_close: ['job'],
      lab_style: ['method', 'out8'],
      lab_step_styles: ['bar', 'bar', 'out8'],
      lab_steps: ['bar', 'bar', 'beats', 'amount', 'bpm', 'rate', 'method', 'id', 'inout64'],
    },
    opens: { lab_part: 'job', lab_notes: 'job', lab_steps: 'job' },
    closes: { job: 'lab_close' },
    chains: [
      (r) => [`lab_part ${r.below(4)} ${r.below(8)} ${r.below(4)} ${r.below(12)} ${r.pick([1, 2, 4, 8])} ${r.below(4)} ${r.below(4)} ? ${r.pick([60, 120, 400])} ${r.pick(RATES)} ?`,
        ...times(4, 'lab_run @ 48000'), 'lab_read @ ? ?', 'lab_run @ ?', 'lab_close @'],
      // As much as is asked for, and the audio of exactly that length.
      (r) => {
        const rate = r.pick([8000, 48000])
        const notes = numbers([0, 1, 60, 0.8, 0, r.pick([0.01, 0.5, 100]), r.pick([0, 36, 127]), r.pick([0, 1, 1e-9]), 0.5, 0.1, 36, 1])
        return [`lab_notes ${notes} ${r.pick([0, 1, 2, 3, 4, 7, 4294967295])} [] 1 120 ${rate}`, ...times(6, 'lab_run @ 4096'), 'lab_run @ 48000', `lab_read @ ${rate / 2}*0 ${rate / 2}*0`, 'lab_close @']
      },
      (r) => [`lab_steps ${r.pick([16, 32])} 1 ${r.pick([0.25, 4])} ${r.pick([0, 0.33, 0.5])} 120 48000 ${r.below(6)} ? ${r.pick([128, 256])}*${r.pick([0, 0.5, 1, 'NaN', 1e308])}`, ...times(3, 'lab_run @ 48000'), 'lab_read @ 96000*0 96000*0', 'lab_close @'],
    ],
  },
  listen: {
    calls: {
      beatbox_hear: ['rate', ...STEREO, 'out64'],
      listen_open: ['method', 'rate', 'channels', 'length'],
      listen_feed: ['job', ...STEREO],
      listen_finish: ['job', 'out64'],
      listen_close: ['job'],
      parts_open: ['method', 'rate', 'channels', 'length'],
      parts_start: ['parts'],
      parts_length: ['parts'],
      parts_feed: ['parts', ...STEREO],
      parts_read: ['parts', 'method', 'channel', 'out'],
      parts_close: ['parts'],
      support_hits: ['rate', ...STEREO, 'out64'],
      support_fit: ['rate', ...STEREO, 'numbers', 'rate', ...STEREO, 'out64'],
    },
    opens: { listen_open: 'job', parts_open: 'parts' },
    closes: { job: 'listen_close', parts: 'parts_close' },
    chains: [
      (r) => {
        const [n, stereo] = [r.pick(LENGTHS), r.chance(0.5)]
        return [`listen_open ${r.pick([0, 1, 2, 4, 5])} ${r.pick(RATES)} ${stereo ? 2 : 1} ${n}`, ...feed(r, 'listen_feed', n, stereo), ...times(2, `listen_finish @ ${ROOM}`), 'listen_close @']
      },
      (r) => {
        const [n, stereo] = [r.pick(LENGTHS), r.chance(0.7)]
        return [`parts_open ${r.below(4)} ${r.pick(RATES)} ${stereo ? 2 : 1} ${n}`, ...times(3, 'parts_start @', 'parts_length @', `parts_feed @ ${sound(r, 'wanted', stereo)}`, ...[0, 1, 2, 3].map((part) => `parts_read @ ${part} 0 ${ROOM}`)), 'parts_close @']
      },
      (r) => [`beatbox_hear ${r.pick(RATES)} ${sound(r, r.pick(LENGTHS))} ${ROOM}`, `support_hits ${r.pick(RATES)} ${sound(r, r.pick(LENGTHS))} ${ROOM}`],
      (r) => [`support_fit ${r.pick(RATES)} ${sound(r, r.pick(LENGTHS))} ${numbers([0, 0.25, r.pick([-1, 0.9, 1e9])])} ${r.pick(RATES)} ${sound(r, r.pick(LENGTHS))} ${ROOM}`],
    ],
  },
  edits: {
    calls: {
      edits_render: ['method', 'decibels', 'rate', ...STEREO, ...OUT],
      edits_sound: ['rate', ...STEREO, 'out64'],
      edits_loops: ['rate', ...STEREO, 'place', 'place', 'out64'],
      edits_fade_loop: ['sound', 'place', 'place', 'place', 'out'],
      edits_level: ['rate', ...STEREO],
      edits_quiet: ['rate', ...STEREO, 'place', 'place', 'out64'],
      edits_cover: ['method', 'rate', ...STEREO, 'place', 'place', 'inout', 'side'],
    },
    opens: {},
    closes: {},
    chains: [
      (r) => {
        const [n, rate] = [r.pick(LENGTHS), r.pick(RATES)]
        return [`edits_render ${r.below(6)} ? ${rate} ${sound(r, n)} ${n}*0 ${n}*0`, `edits_sound ${rate} ${sound(r, n)} 2*0`, `edits_loops ${rate} ${sound(r, n)} ${r.pick([0, 1, Math.floor(n / 3)])} ${n} 9*0`, `edits_level ${rate} ${sound(r, n)}`]
      },
      (r) => {
        const n = r.pick(LENGTHS)
        return [`edits_fade_loop ${n}*${r.pick(LIKE)} ${r.pick([0, 0.5, 1, n / 2])} ${r.pick([n, n - 0.5, 1])} ${r.pick([0, 1, n / 4, n])} ${n}*0`]
      },
      // A word that is covered: its borders go to quiet places, and then something lies over it.
      (r) => {
        const [n, rate, stereo] = [r.pick(LENGTHS), r.pick(RATES), r.chance(0.5)]
        const [from, to] = [r.pick([0, 1, 0.5, Math.floor(n / 3), n - 1]), r.pick([n, Math.floor(n / 2), Math.floor(n / 3) + 1, 1])]
        const audio = sound(r, n, stereo)
        return [`edits_quiet ${rate} ${audio} ${from} ${to} 2*0`, `edits_cover ${r.below(6)} ${rate} ${audio} ${from} ${to} ${sound(r, n, stereo)}`]
      },
    ],
  },
  master: {
    calls: {
      master_open: ['rate', 'length'],
      master_feed: ['job', ...STEREO],
      master_run: ['job', 'method', 'amount'],
      master_report: ['job', 'out64'],
      master_read: ['job', 'at', ...OUT],
      master_close: ['job'],
    },
    opens: { master_open: 'job' },
    closes: { job: 'master_close' },
    chains: [(r) => {
      const n = r.pick(LENGTHS)
      return [`master_open ${r.pick(RATES)} ${n}`, ...feed(r, 'master_feed', n, true), `master_run @ ${r.below(4)} ?`, 'master_report @ 10*0', `master_read @ 0 ${n}*0 ${n}*0`, 'master_read @ ? ? ?', 'master_close @']
    }],
  },
  play: {
    calls: {
      play_open: ['rate'],
      play_close: ['job'],
      play_choose: ['job', 'method', 'method'],
      play_set: ['job', 'method', 'setting'],
      play_note: ['job', 'pitch', 'amount'],
      play_release: ['job', 'pitch'],
      play_sustain: ['job', 'flag'],
      play_arp: ['job', 'flag'],
      play_silence: ['job'],
      play_render: ['job', ...OUT],
    },
    opens: { play_open: 'job' },
    closes: { job: 'play_close' },
    chains: [(r) => [`play_open ${r.pick(RATES)}`, `play_choose @ ${r.pick([1, 2, 7, 11, 14, 16, 20, 21, 24, 28, 30, 31, r.below(80)])} ${r.pick([0, 1, 5, 4294967295])}`, ...times(6, `play_set @ ${r.below(80)} ?`), `play_arp @ ${r.below(2)}`,
      ...times(3, 'play_note @ ? 0.9', 'play_render @ 4096*0 4096*0', 'play_release @ ?', 'play_sustain @ ?', 'play_render @ ? ?'), 'play_silence @', 'play_render @ 128*0 128*0', 'play_close @']],
  },
  process: {
    calls: {
      process_new: ['method', 'rate', 'bpm', 'beats'],
      process_set: ['job', 'method', 'setting'],
      process_latency: ['job'],
      process_run: ['job', 'inout', 'same'],
      process_close: ['job'],
    },
    opens: { process_new: 'job' },
    closes: { job: 'process_close' },
    chains: [(r) => [`process_new ${r.below(64)} ${r.pick(RATES)} ? ?`, ...Array.from({ length: r.below(12) }, () => `process_set @ ${r.below(r.pick([8, 30, 70]))} ?`), 'process_latency @',
      ...Array.from({ length: 5 }, () => `process_run @ ${r.pick([1, 7, 128, 4096, 4096])}*${r.pick(LIKE)} ?`), 'process_close @']],
  },
  repair: {
    calls: {
      repair_new: ['rate', 'flag', 'length'],
      repair_feed: ['job', ...STEREO],
      repair_start: ['job', 'method', 'amount', 'at', 'at'],
      repair_step: ['job', 'piece'],
      repair_read: ['job', 'at', ...OUT],
      repair_sound: ['job', 'amount', 'frames', 'frames', 'outu32'],
      repair_info: ['job', 'out64'],
      repair_close: ['job'],
      repair_tone: [...STEREO, 'rate', 'time', 'hz', 'out64'],
      repair_paint: ['inout', 'side', 'rate', 'numbers', 'mask', 'amount'],
    },
    opens: { repair_new: 'job' },
    closes: { job: 'repair_close' },
    chains: [
      (r) => {
        const [n, stereo] = [r.pick(LENGTHS), r.chance(0.5)]
        const from = r.pick([0, 0, Math.floor(n / 3)])
        return [`repair_new ${r.pick(RATES)} ${stereo ? 1 : 0} ${n}`, ...feed(r, 'repair_feed', n, stereo), 'repair_sound @ ? ? ? ?', `repair_start @ ${r.below(6)} ${r.pick([0, 0.01, 0.5, 1])} ${from} ${r.pick([from, n])}`,
          ...times(3, 'repair_step @ ?'), 'repair_step @ 65536', 'repair_step @ 65536', 'repair_info @ 3*0', `repair_read @ 0 ${n}*0 ${stereo ? `${n}*0` : '[]'}`, 'repair_read @ ? ? ?', 'repair_close @']
      },
      (r) => [`repair_tone ${sound(r, r.pick(LENGTHS))} ${r.pick(RATES)} ? ? 1003*0`],
      (r) => [`repair_paint ${sound(r, r.pick(LENGTHS))} ${r.pick(RATES)} ${numbers([0.01, r.pick([440, 0, 1e9, 30]), 0.05, r.pick([660, 440, 23999]), r.pick([0.1, 0.05, 1e6]), 440])} ${r.pick([0, 1, 7, 4294967295, -2])} ${r.pick([-1, 0, 0.5, 1])}`],
    ],
  },
  advice: {
    calls: Object.fromEntries(['advice', 'advice_balance'].flatMap((name) => {
      const job = name === 'advice' ? 'job' : 'ear'
      return Object.entries({ open: ['rate'], begin: [job, 'id', 'numbers'], feed: [job, ...STEREO], finish: [job], report: [job, 'out8'], close: [job], ...(name === 'advice' && { clashes: [job, 'out8'] }) })
        .map(([call, kinds]) => [`${name}_${call}`, kinds])
    })),
    opens: { advice_open: 'job', advice_balance_open: 'ear' },
    closes: { job: 'advice_close', ear: 'advice_balance_close' },
    chains: [(r) => {
      const name = r.pick(['advice', 'advice', 'advice_balance'])
      const track = (id) => [`${name}_begin @ ${id} ${r.pick(['[]', '[0,100,4096]', '[4096,100]', '?'])}`, ...feed(r, `${name}_feed`, r.pick(LENGTHS), true), `${name}_finish @`]
      return [`${name}_open ${r.pick(RATES)}`, ...[1, 2, 3].flatMap(track), ...track(0), ...(name === 'advice' ? [`advice_clashes @ ${ROOM}`] : []), `${name}_report @ ${ROOM}`, `${name}_close @`]
    }],
  },
  stretch: {
    // At 192 kHz, four times as fast and two octaves down, one job needs 195 MB, however long the recording is.
    limit: 2 ** 28,
    calls: {
      stretch_hits: ['rate', ...STEREO, 'out64'],
      stretch_open: ['rate', 'speed', 'semitones', 'length'],
      stretch_open_map: ['rate', 'numbers', 'semitones', 'length'],
      stretch_frames: ['job'],
      stretch_feed: ['job', ...STEREO],
      stretch_read: ['job', ...OUT],
      stretch_close: ['job'],
      stretch_drums: ['rate', 'speed', 'numbers', 'semitones', 'length'],
      stretch_voice: ['rate', 'semitones', 'inout', 'side'],
    },
    opens: { stretch_open: 'job', stretch_open_map: 'job', stretch_drums: 'job' },
    closes: { job: 'stretch_close' },
    chains: [
      (r) => {
        const [n, rate, stereo] = [r.pick(LENGTHS), r.pick(RATES), r.chance(0.5)]
        const semitones = r.pick([-24, -7.3, 0, 0, 12, 24])
        const open = r.pick([`stretch_open ${rate} ? ${semitones} ${n}`, `stretch_open_map ${rate} ${pairs(r)} ${semitones} ${n}`, `stretch_drums ${rate} ? ${r.pick(['[]', pairs(r)])} ${semitones} ${n}`])
        const size = r.pick([128, 4096, 16384])
        const read = `stretch_read @ ${size}*0 ${stereo ? `${size}*0` : '[]'}`
        return [open, 'stretch_frames @', ...times(2, ...feed(r, 'stretch_feed', n, stereo).flatMap((call) => [call, read, read])), ...times(3, read), 'stretch_close @']
      },
      (r) => [`stretch_hits ${r.pick(RATES)} ${sound(r, r.pick(LENGTHS))} ${ROOM}`, `stretch_voice ${r.pick(RATES)} ${r.pick([-12, 0, 3, 12])} ${sound(r, r.pick(LENGTHS))}`],
    ],
  },
  speechband: {
    calls: { speech_notes: ['sound', 'out64'] },
    opens: {},
    closes: {},
    // At least 3200 frames at 16 kHz, or it answers 0 at once.
    chains: [(r) => [`speech_notes ${r.pick([3199, 3200, 16000, 48000, 96000])}*${r.pick(['speech', 'speech', ...LIKE])} ${r.pick(['[]', '6*0', ROOM])}`]],
  },
  tune: {
    calls: {
      tune_voice: ['job', 'method', 'method', 'method', 'semitones', 'numbers', 'numbers', ...STEREO, 'out'],
      tune_open: ['rate'],
      tune_feed: ['job', ...STEREO],
      tune_hear: ['job', 'time'],
      tune_first: ['job', 'method', 'mask', 'numbers', 'out64'],
      tune_find: ['job', 'method', 'mask', 'numbers', 'out64'],
      tune_start: ['job', 'amount', 'time', 'amount'],
      tune_change: ['job', ...STEREO, ...OUT],
      tune_close: ['job'],
    },
    opens: { tune_open: 'job' },
    closes: { job: 'tune_close' },
    chains: [(r) => {
      const [n, stereo] = [r.pick([...LENGTHS, 48000, 96000]), r.chance(0.5)]
      const left = `${n}*${r.pick(['tone', 'tone', 'tone', 'loud', 'hits', '0'])}`
      const audio = `${left} ${stereo ? left : '[]'}`
      const own = r.pick(['[]', '[-1]', '[0]', '[60]', '[NaN]', '[1e308]'])
      const change = `tune_change @ ${audio} ${n}*0 ${stereo ? `${n}*0` : '[]'}`
      return [`tune_open ${r.pick(RATES)}`, `tune_feed @ ${audio}`, 'tune_hear @ 0.1', `tune_first @ ? ? ${own} ?`, 'tune_hear @ 100', ...[4, 8, 12].map((room) => `tune_find @ ? ${r.pick([0, 1, 4095])} ${own} ${room}*0`),
        'tune_start @ ? ? ?', change, `tune_change @ [] [] ${n}*0 ${stereo ? `${n}*0` : '[]'}`,
        `tune_voice @ ${r.below(4)} ${r.below(12)} ${r.below(12)} ${r.pick([-12, 0, 5])} ${r.pick(['[]', '[0,60,0]', '?'])} ${r.pick(['[]', '?'])} ${audio} ${n}*0`, 'tune_close @']
    }],
  },
  beats: {
    calls: {
      beats_open: ['rate', 'bar'],
      beats_feed: ['job', ...STEREO],
      beats_hint: ['job', 'numbers'],
      beats_finish: ['job', 'out64'],
      beats_close: ['job'],
      beats_map: ['numbers', 'time', 'bpm', 'out64'],
      beats_parts_open: ['rate'],
      beats_parts_feed: ['parts', 'method', ...STEREO],
      beats_parts_likely: ['parts', 'out64'],
      beats_parts_close: ['parts'],
    },
    opens: { beats_open: 'job', beats_parts_open: 'parts' },
    closes: { job: 'beats_close', parts: 'beats_parts_close' },
    chains: [
      (r) => [`beats_open ${r.pick(RATES)} ${r.pick([0, 3, 4, 6])}`, ...times(1 + r.below(3), ...feed(r, 'beats_feed', r.pick(LENGTHS))), `beats_finish @ ${ROOM}`, `beats_hint @ ${r.pick(['[0,0]', '[4,0.5]', '[3,1e-9,0,1]', '[6,0,0.1,0.6,1.1]', '[4,0,1,1]', '[0,1e308]', '?'])}`, `beats_finish @ ${ROOM}`, 'beats_close @'],
      (r) => [`beats_parts_open ${r.pick(RATES)}`, ...times(1 + r.below(4), `beats_parts_feed @ ${r.below(6)} ${sound(r, r.pick(LENGTHS))}`), `beats_parts_likely @ ${ROOM}`, `beats_parts_likely @ ${ROOM}`, 'beats_parts_close @'],
      (r) => [`beats_map ${r.pick(['[4,4,0,0.5,1,1.5,0,1,2,3,4,1]', '[4,2,0,1e-9,0,1,2,1]', '[1,1,0,0,1,0]', '[4,0]', '[16,3,0,3599,3600,0,1,15,1,0,2,1]'])} ${r.pick([2, 0.001, 4000])} ? ${ROOM}`],
    ],
  },
  reference: {
    calls: {
      reference_measure_open: ['rate'],
      reference_measure_feed: ['job', ...STEREO],
      reference_measure_finish: ['job', 'out64'],
      reference_measure_close: ['job'],
      reference_suggest_open: ['rate', 'length'],
      reference_suggest_feed: ['match', ...STEREO],
      reference_suggest_run: ['match', 'method', 'numbers', 'percent'],
      reference_suggest_report: ['match', 'out64'],
      reference_suggest_read: ['match', 'at', ...OUT],
      reference_suggest_close: ['match'],
      reference_voices_open: [],
      reference_voices_begin: ['pair', 'flag', 'rate'],
      reference_voices_feed: ['pair', ...STEREO],
      reference_voices_finish: ['pair', 'out64'],
      reference_voices_close: ['pair'],
    },
    opens: { reference_measure_open: 'job', reference_suggest_open: 'match', reference_voices_open: 'pair' },
    closes: { job: 'reference_measure_close', match: 'reference_suggest_close', pair: 'reference_voices_close' },
    chains: [
      (r) => [`reference_measure_open ${r.pick(RATES)}`, ...feed(r, 'reference_measure_feed', r.pick(LENGTHS), true), ...times(2, 'reference_measure_finish @ 9*0'), 'reference_measure_close @'],
      (r) => {
        const n = r.pick(LENGTHS)
        const goal = r.pick(['[-20,-20,-25,-30,-14,-1,8,0.3,1]', '[0,0,0,0,0,0,0,0,0]', `9*${r.pick([1e308, -1e308, -200, 'NaN'])}`])
        return [`reference_suggest_open ${r.pick(RATES)} ${n}`, ...feed(r, 'reference_suggest_feed', n, true), `reference_suggest_run @ ${r.below(5)} ${goal} ${r.pick([0, 50, 100])}`, 'reference_suggest_report @ 21*0', `reference_suggest_read @ 0 ${n}*0 ${n}*0`, 'reference_suggest_close @']
      },
      (r) => ['reference_voices_open', ...[0, 1, 0].flatMap((good) => [`reference_voices_begin @ ${good} ${r.pick(RATES)}`, ...feed(r, 'reference_voices_feed', r.pick(LENGTHS))]), 'reference_voices_finish @ 28*0', 'reference_voices_close @'],
    ],
  },
  align: {
    calls: {
      align_line_up: [...STEREO, ...STEREO, 'rate', 'out64'],
      align_words: [...STEREO, 'rate', 'numbers', ...STEREO, 'rate', 'numbers', 'numbers', 'out64'],
      align_words_way: ['numbers', 'amount', 'time', 'time', 'out64'],
    },
    opens: {},
    closes: {},
    chains: [
      (r) => [`align_line_up ${sound(r, r.pick(LENGTHS))} ${sound(r, r.pick(LENGTHS))} ${r.pick(RATES)} 4*0`],
      (r) => [`align_words ${sound(r, r.pick(LENGTHS))} ${r.pick(RATES)} ${pairs(r)} ${sound(r, r.pick(LENGTHS))} ${r.pick(RATES)} ${pairs(r)} ${numbers([r.pick([0.01, 0.2, 1]), r.pick([0, 1, 1e308]), r.pick([0, 0.5, 'NaN'])])} ${ROOM}`],
      (r) => [`align_words_way ${numbers([r.pick([0, 5]), ...times(1 + r.below(30), r.pick([0, 0.1, -0.1, -3]), r.pick([0, 1, 2]))].concat(r.chance(0.1) ? [1] : []))} ${r.pick([0, 0.5, 1])} ${r.pick([0, 5])} ${r.pick([0.1, 6, 1e6])} ${ROOM}`],
    ],
  },
  ride: {
    calls: { ride_open: ['rate'], ride_feed: ['job', ...STEREO], ride_levels: ['job', 'out'], ride_close: ['job'] },
    opens: { ride_open: 'job' },
    closes: { job: 'ride_close' },
    chains: [(r) => [`ride_open ${r.pick(RATES)}`, ...feed(r, 'ride_feed', r.pick(LENGTHS)), `ride_levels @ ${ROOM}`, ...feed(r, 'ride_feed', r.pick(LENGTHS)), 'ride_levels @ ?', 'ride_close @']],
  },
  voice: {
    calls: {
      voice_new: ['rate', 'flag', 'length'],
      voice_feed: ['job', ...STEREO],
      voice_step: ['job', 'piece'],
      voice_marks: ['job', 'out64'],
      voice_turn: ['job', 'numbers'],
      voice_read: ['job', 'at', ...OUT],
      voice_close: ['job'],
    },
    opens: { voice_new: 'job' },
    closes: { job: 'voice_close' },
    chains: [(r) => {
      const [n, stereo] = [r.pick(LENGTHS), r.chance(0.5)]
      return [`voice_new ${r.pick(RATES)} ${stereo ? 1 : 0} ${n}`, ...feed(r, 'voice_feed', n, stereo), ...times(2, 'voice_step @ ?'), 'voice_step @ 65536', 'voice_step @ 65536', `voice_marks @ ${ROOM}`,
        // The page asks for the marks first; here one of these has their number.
        ...times(2, ...[0, 1, 2, 3, 4, 5].map((count) => `voice_turn @ ${count}*${r.pick([0, 0.5, 1, 'NaN'])}`)), `voice_read @ 0 ${n}*0 ${stereo ? `${n}*0` : '[]'}`, 'voice_close @']
    }],
  },
  mp3: {
    calls: { mp3_open: ['rate', 'channels', 'kbps'], mp3_write: ['job', ...STEREO], mp3_finish: ['job'], mp3_take: ['job', 'out8'], mp3_head: ['job', 'out8'], mp3_close: ['job'] },
    opens: { mp3_open: 'job' },
    closes: { job: 'mp3_close' },
    chains: [(r) => {
      const stereo = r.chance(0.5)
      return [`mp3_open ${r.pick([44100, 48000])} ${stereo ? 2 : 1} ${r.pick([128, 192, 256, 320])}`, ...times(1 + r.below(2), ...feed(r, 'mp3_write', r.pick(LENGTHS), stereo), `mp3_take @ ${ROOM}`), 'mp3_finish @', `mp3_take @ ${ROOM}`, 'mp3_head @ 2000*0', 'mp3_close @']
    }],
  },
  sections: {
    calls: { sections_open: ['rate'], sections_feed: ['job', ...STEREO], sections_finish: ['job', 'numbers', 'out64'], sections_close: ['job'] },
    opens: { sections_open: 'job' },
    closes: { job: 'sections_close' },
    chains: [(r) => [`sections_open ${r.pick(RATES)}`, ...times(1 + r.below(4), ...feed(r, 'sections_feed', r.pick(LENGTHS))), `sections_finish @ ${r.pick(['[]', '[0,2,4,6,8]', '[0,0,0]', '[1,NaN]', '[0,1e-9,1e308]', '?'])} ${ROOM}`, 'sections_close @']],
  },
  alike: {
    calls: { alike_describe: ['rate', ...STEREO, 'out'], alike_nearest: ['f32', 'f32', 'out64'] },
    opens: {},
    closes: {},
    chains: [
      (r) => [`alike_describe ${r.pick(RATES)} ${sound(r, r.pick(LENGTHS))} ${SIZE}*0`],
      (r) => [`alike_nearest ${SIZE}*${r.pick(['noise', 0, 3.4e38, 'NaN'])} ${r.pick([0, SIZE - 1, SIZE, 10 * SIZE, 100 * SIZE])}*${r.pick(['noise', 0, 999, 3.4e38, 'NaN'])} ?`],
    ],
  },
  unmix: {
    // The answer of the model for a piece alone is 53 MB.
    limit: 2 ** 28,
    calls: {
      unmix_open: ['rate', 'channels', 'length'],
      unmix_pieces: ['job'],
      unmix_start: ['job'],
      unmix_length: ['job'],
      unmix_feed: ['job', ...STEREO],
      unmix_model: ['job', 'out', 'out'],
      unmix_apply: ['job', 'sound'],
      unmix_ready: ['job'],
      unmix_read: ['job', 'method', 'channel', 'out'],
      unmix_close: ['job'],
    },
    opens: { unmix_open: 'job' },
    closes: { job: 'unmix_close' },
    chains: [
      (r) => {
        const stereo = r.chance(0.5)
        return [`unmix_open ${r.pick(RATES)} ${stereo ? 2 : 1} ${r.pick([...LENGTHS, 500000])}`, 'unmix_pieces @', ...times(2, 'unmix_start @', 'unmix_length @', `unmix_feed @ ${sound(r, 'wanted', stereo)}`,
          `unmix_model @ 102400*0 ${4 * 801 * 1025}*0`, `unmix_apply @ ${16 * 801 * 1025}*${r.pick(LIKE)}`, 'unmix_ready @', `unmix_read @ ${r.below(4)} ${r.below(2)} 2000000*0`), 'unmix_close @']
      },
    ],
  },
}
