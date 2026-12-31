// One disposable worker per job. It asks for a range only after processing the
// previous one. The caller can keep using its original audio, even after abort.
import { workerFault } from './late.js'
let busy = false

async function run(kind, { channels, rate }, progress = () => {}, signal, method) {
  if (busy) throw Error('Another analysis is running')
  signal?.throwIfAborted()
  const frames = channels?.[0]?.length
  if (!Number.isInteger(rate) || rate < 8000 || rate > 192000 ||
      !Array.isArray(channels) || ![1, 2].includes(channels.length) ||
      !frames || frames > 100_000_000 ||
      !channels.every((c) => c instanceof Float32Array && c.length === frames)) {
    throw RangeError('Expected nonempty mono or stereo audio at 8000–192000 Hz')
  }
  if (method === 1 && channels.length !== 2) throw Error('Centre separation requires stereo audio')

  const worker = new Worker(new URL('./listen-worker.js', import.meta.url), { type: 'module' })
  busy = true
  let abort
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason)
      signal?.addEventListener('abort', abort, { once: true })
      worker.onerror = (event) => reject(Error(workerFault(event)))
      worker.onmessageerror = () => reject(Error('Could not read the analysis result'))
      worker.onmessage = ({ data }) => {
        try {
          if (data.error) throw Error(data.error)
          if (data.result) {
            progress(1)
            resolve(data.result)
            return
          }
          progress(data.progress)
          if (signal?.aborted || !data.length) return
          const parts = channels.map((c) => c.slice(data.start, data.start + data.length))
          worker.postMessage(parts, parts.map((c) => c.buffer))
        } catch (error) {
          reject(error)
        }
      }
      worker.postMessage({ kind, rate, frames, channels: channels.length, method })
    })
  } finally {
    signal?.removeEventListener('abort', abort)
    worker.terminate()
    busy = false
  }
}

/**
 * Key [tonic, mode, confidence] or null and chords [start, end, root, kind].
 * Times in seconds. C = 0, missing root = -1. Modes 0/1 are major/minor.
 * Chord kinds in order: major, minor, dominant 7, minor 7, sus2, sus4, power.
 */
export function harmony(audio, progress, signal) {
  return run(0, audio, progress, signal)
}

/** Rows of [start seconds, duration seconds, MIDI pitch, velocity, cents]. For tablature the last word is a bend or slide code. */
export function melody(audio, progress, signal, tablature = false) {
  return run(tablature ? 6 : 1, audio, progress, signal)
}

/** Rows of [seconds, kind, strength]. Kinds 0–4 are kick, snare, closed hat, open hat and other. */
export function drums(audio, progress, signal) {
  return run(2, audio, progress, signal)
}

/**
 * What a sampler needs to know of a recording: { start, pitch, loops }. `start` is the first frame of the sound. `pitch` is
 * { hz, key, cents above that key } or null. `loops` are up to five rows of [start frame, end frame, frames to blend before
 * the end, score from 0 to 1], the best one first, and none if the sound cannot be held.
 */
export function loops(audio, progress, signal) {
  return run(4, audio, progress, signal)
}

/** One note as plain numbers for `app_note_tones`; a single number says why it cannot be taken apart. See resynth/tones.blood. */
export function tones(audio, progress, signal) {
  return run(5, audio, progress, signal)
}

/**
 * Returns { channels, rate } for each part, in order. 'hits' gives hits, tones,
 * remainder. 'centre' gives centre, sides. 'repeat' gives background, foreground.
 * 'four' gives drums, bass, voice and the rest.
 */
export async function separate(audio, method, progress, signal) {
  const index = ['hits', 'centre', 'repeat', 'four'].indexOf(method)
  if (index < 0) throw RangeError('Unknown separation method')
  return run(3, audio, progress, signal, index)
}
