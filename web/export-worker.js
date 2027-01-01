// Renders and encodes audio exports off the main thread so the interface stays responsive and can cancel cleanly.
import { finerNote, tryFiner } from './finer.js'
import { renderListening } from './listening-page.js'
import { exportStems } from './stems.js'
import { rest } from './wasm.js'
import { exportFiles, rateOf } from './wav.js'
import { arrive } from './late.js'

let active = null
// What waits for a recording, in the order of the questions. Stems ask when their turn comes, because all of them may not fit in memory.
const asked = []
// Parts of long recordings that are on their way, by the number of the question.
const parts = new Map()
let questions = 0
// How many stems to make at once. The page says so again when the song starts or stops.
let room = 1
// Whether to leave time to the song that plays, and the workers that must know it too.
let playing = false
const helpers = []

function startHelper() {
  const worker = new Worker(new URL('./stem-worker.js', import.meta.url), { type: 'module' })
  worker.postMessage({ type: 'playing', playing })
  helpers.push(worker)
  return worker
}

function ask(id) {
  return new Promise((resolve) => {
    asked.push({ id, resolve })
    globalThis.postMessage({ type: 'need', id })
  })
}

/** Frames `from` to `from + count` of a long recording. */
function askPart(id, from, count) {
  return new Promise((resolve, reject) => {
    parts.set(++questions, { resolve, reject })
    globalThis.postMessage({ type: 'part', question: questions, id, from, count })
  })
}

/** Exports every track on its own. `saved` is the project as `app_save` gives it, in UTF-8. */
function stems({ wasm, plan, saved, projectRate, settings, budget }, onProgress, signal) {
  const { format = 'wav' } = settings
  return exportStems(
    {
      module: new WebAssembly.Module(wasm),
      rate: rateOf(format, settings.rate >= 8000 && settings.rate <= 192000 ? Math.round(settings.rate) : projectRate),
      projectRate,
      plan,
      format,
      bitrate: settings.bitrate,
      saved: JSON.parse(new TextDecoder().decode(saved)),
      sample: ask,
      room: () => room,
      budget,
      start: startHelper,
      bits: settings.bits,
      range: settings.range === 'song' ? 'song' : [settings.start_s, settings.end_s],
      clipsEnd: settings.clips_end_s,
      effects: settings.effects,
      groups: settings.groups,
      place: settings.place ? { markers: settings.markers, bpm: settings.bpm, key: settings.key, loop: settings.range === 'loop' } : null,
    },
    onProgress,
    signal,
  )
}

globalThis.onmessage = async ({ data }) => {
  if (data?.type === 'cancel') {
    active?.abort()
    return
  }
  if (data?.type === 'playing') {
    playing = data.playing
    rest(playing)
    for (const worker of helpers) worker.postMessage(data)
    return
  }
  if (data?.type === 'sample') {
    const at = asked.findIndex(({ id }) => id === data.id)
    if (at >= 0) asked.splice(at, 1)[0].resolve(data.sample)
    return
  }
  if (data?.type === 'part') {
    const { resolve, reject } = parts.get(data.question)
    parts.delete(data.question)
    if (data.error) reject(Error(data.error))
    else resolve(data.sample)
    return
  }
  if (data?.type === 'room') {
    room = data.room
    return
  }
  const controller = new AbortController()
  active = controller
  room = data.room ?? 1
  let lastReport = 0
  function report(value, stage) {
    const now = performance.now()
    if (value < 1 && now - lastReport < 40) return
    lastReport = now
    globalThis.postMessage({ type: 'progress', value, stage })
  }
  try {
    if (data.settings.stems) {
      const result = await stems(data, (value) => report(value, 'Exporting the tracks…'), controller.signal)
      globalThis.postMessage({ type: 'stems', ...result })
      return
    }
    const { wasm, plan, samples, projectRate, settings, picture } = data
    const sampleMap = new Map(samples.map((s) => [s.id, s.channels ? { rate: s.rate, channels: s.channels } : { rate: s.rate, sides: s.sides, frames: s.frames, read: (from, count) => askPart(s.id, from, count) }]))
    const module = new WebAssembly.Module(wasm)
    if (data.trial) {
      const { start_s: start, end_s: end } = settings
      const times = await tryFiner({ module, plan, samples: sampleMap, projectRate, start, end, seconds: data.trial.seconds })
      globalThis.postMessage({ type: 'trial', note: finerNote(times) })
      return
    }
    if (settings.listening) {
      const page = await renderListening({ module, plan, samples: sampleMap, projectRate, settings: { ...settings, finer: false }, signal: controller.signal }, report, exportFiles)
      globalThis.postMessage({ type: 'done', page })
      return
    }
    // What a video of the song draws of it.
    const video = settings.look && await arrive(() => import('./song-video.js'))
    let look
    const { files, ...result } = await exportFiles({
      module,
      plan,
      samples: sampleMap,
      projectRate,
      settings,
      picture,
      deferCompressed: true,
      onMix: video && ((mix, rate) => { look = video.lookOf(mix, rate, settings.look) }),
      signal: controller.signal,
      onProgress: report,
    })
    // Pieces of one mix share its memory, which can be handed over only once.
    const transfer = new Set(files.flatMap(({ mix }) => mix?.blocks.flat().map(({ buffer }) => buffer) ?? []))
    const made = files.map(({ parts, mime, ...file }) => (parts ? { ...file, blob: new Blob(parts, { type: mime }) } : file))
    globalThis.postMessage({ type: 'done', files: made, look, ...result }, [...transfer])
  } catch (error) {
    if (error?.name === 'AbortError' || controller.signal.aborted) {
      globalThis.postMessage({ type: 'cancelled' })
    } else {
      globalThis.postMessage({ type: 'error', message: error?.message || 'Export failed' })
    }
  } finally {
    if (active === controller) active = null
  }
}
