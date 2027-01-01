// Speech analysis runs on a worker. Only its notes come back to the song.
import { alloc, CHUNK, instantiate, lend, pull } from './wasm.js'
import { fetchPart, workerFault } from './late.js'
import { resampleChannels } from './wav.js'

const RATE = 16000
const SECONDS = 120
const ROOM = 189000

/** Mono at the rate of speech_notes. The worker owns both channels and can reuse the left one. */
export function speechNotes(x, { rate, channels: [left, right] }) {
  if (right) for (let i = 0; i < left.length; i++) left[i] = (left[i] + right[i]) * 0.5
  const [input] = resampleChannels([left], rate, RATE)
  return lend(x, [input], (ptr, length) => {
    const out = alloc(x, ROOM * 8)
    try {
      const n = x.speech_notes(ptr, length, out, ROOM) >>> 0
      if (n > ROOM) throw Error('This speech makes too many notes. Try a shorter clip.')
      return new Float64Array(x.memory.buffer, out, n).slice()
    } finally {
      x.blood_free(out, ROOM * 8)
    }
  })
}

export function createSpeechMusic({ ui, store, report, start = () => new Worker(new URL(import.meta.url), { type: 'module' }) }) {
  let current
  function stop() {
    current?.worker?.terminate()
    current = undefined
  }

  async function listen(clip) {
    stop()
    const mine = current = {}
    const { exports: x, handle, wake } = ui()
    function answer({ words = new Float64Array(0), error }) {
      if (mine !== current) return
      stop()
      if (ui()?.handle !== handle) return
      lend(x, [words], (ptr, n) => x.app_speech_notes(handle, clip, ptr, n))
      wake()
      if (error) report(error)
    }
    try {
      const [sample, offset, dur] = pull(x, Float64Array, (ptr, n) => x.app_clip_source(handle, clip, ptr, n), 6)
      if (!sample || !(dur > 0)) throw Error('Select a recording of speech.')
      if (dur > SECONDS) throw Error('Choose at most two minutes of speech.')
      const audio = await store.samplePart(sample, offset, offset + dur, CHUNK)
      if (mine !== current || ui()?.handle !== handle) return
      if (!audio) throw Error('The recording for this clip is missing.')
      const { rate, at } = audio
      const from = Math.round(offset * rate) - at
      const end = from + Math.round(dur * rate)
      // Never transfer the recording kept by the store.
      const channels = audio.channels.map(side => side.slice(from, end))
      if (!channels[0]?.length) throw Error('The clip is empty.')
      const worker = mine.worker = start()
      worker.onerror = event => answer({ error: workerFault(event) })
      worker.onmessage = ({ data }) => answer(data)
      worker.postMessage({ rate, channels }, channels.map(side => side.buffer))
    } catch (error) {
      answer({ error: error.message })
    }
  }
  return { listen, stop }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = async ({ data }) => {
    try {
      const response = await fetchPart(new URL('./speechband.wasm', import.meta.url))
      if (!response.ok) throw Error('Could not load speechband.wasm.')
      const x = instantiate(await WebAssembly.compile(await response.arrayBuffer()))
      const words = speechNotes(x, data)
      postMessage({ words }, [words.buffer])
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
