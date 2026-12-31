// Splits a song with the trained model of the installed program; see docs/design/ai-stems.md. All but the model runs here.
import { workerFault } from './late.js'

// Two hours at the highest rate.
const LONGEST = 7200 * 192000

/**
 * Drums, bass, voice and the rest of a mono or stereo recording, each as { channels, rate }. Together they are the recording.
 * `run(mel, spectrum)` asks the model about one piece and answers with a promise of its masks, all as `Float32Array`; it gets one
 * piece at a time. `progress` hears how much is done, from 0 to 1, after each piece. What `run` throws comes out of here. After
 * `signal` nothing goes on, but a piece that the model has at that moment is for the caller to stop.
 */
export async function unmix({ channels, rate }, run, progress = () => {}, signal) {
  signal?.throwIfAborted()
  const frames = channels?.[0]?.length
  if (!Number.isInteger(rate) || rate < 8000 || rate > 192000 || ![1, 2].includes(channels?.length) || !frames || frames > LONGEST ||
      !channels.every((c) => c instanceof Float32Array && c.length === frames)) {
    throw RangeError('Expected mono or stereo audio at 8000–192000 Hz, up to two hours')
  }
  const worker = new Worker(new URL('./unmix-worker.js', import.meta.url), { type: 'module' })
  let abort
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason)
      signal?.addEventListener('abort', abort, { once: true })
      worker.onerror = (event) => reject(Error(workerFault(event)))
      worker.onmessageerror = () => reject(Error('Could not read the parts'))
      worker.onmessage = async ({ data }) => {
        try {
          if (signal?.aborted) return
          if (data.error) throw Error(data.error)
          if (data.result) {
            progress(1)
            resolve(data.result)
          } else if (data.mel) {
            const masks = await run(data.mel, data.spectrum)
            if (signal?.aborted) return
            if (!(masks instanceof Float32Array)) throw Error('The answer of the model cannot be used')
            worker.postMessage({ masks })
          } else {
            progress(data.progress)
            if (signal?.aborted) return
            const sound = channels.map((c) => c.slice(data.start, data.start + data.length))
            worker.postMessage({ sound }, sound.map((c) => c.buffer))
          }
        } catch (error) {
          reject(error)
        }
      }
      worker.postMessage({ rate, frames, channels: channels.length })
    })
  } finally {
    signal?.removeEventListener('abort', abort)
    worker.terminate()
  }
}
