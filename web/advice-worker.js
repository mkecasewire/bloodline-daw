// One offline engine, one analyser, no rendered tracks kept. Only the main thread owns the sample store.
import { Engine } from './engine.js'
import { chunks, instantiate, lend, mixPlan, planSeconds, pull, wholePlan } from './wasm.js'

const BLOCK = 4096

// Like stem export, take tracks after their faders and before buses and the main chain.
// Keep their instruments, effects, sample assignments and notes from the whole v2 plan.
function streams(plan) {
  const tracks = Array.from({ length: plan[8] }, (_, i) => ({
    row: plan.subarray(20 + 6 * i, 26 + 6 * i),
    devices: [], params: [], slots: [], clips: [], lanes: [], points: [],
  }))
  const devices = 20 + tracks.length * 6
  const owners = []
  let param = devices + plan[9] * 6
  let slot = param + plan[10]
  for (let i = 0; i < plan[9]; i++) {
    const device = plan.slice(devices + i * 6, devices + i * 6 + 6)
    const track = tracks[device[1]]
    if (track) {
      owners[i] = { track, index: track.devices.length / 6 }
      device[1] = 0
      track.devices.push(...device)
      track.params.push(...plan.subarray(param, param + device[4]))
      track.slots.push(...plan.subarray(slot, slot + device[5]))
    }
    param += device[4]
    slot += device[5]
  }
  let at = slot + plan[12] * 4
  for (let i = 0; i < plan[15]; i++, at += 9) {
    tracks[plan[at]].clips.push(0, ...plan.subarray(at + 1, at + 9))
  }
  let note = at + tracks.length
  for (const track of tracks) {
    track.notes = plan.subarray(note, note + plan[at++] * 4)
    note += track.notes.length
  }
  // A stem has one track and just its devices. Keep their lanes and remap their indices.
  let lane = note
  let point = lane + plan[17] * 4
  for (let i = 0; i < plan[17]; i++, lane += 4) {
    const [what, index, param, count] = plan.subarray(lane, lane + 4)
    const track = what === 0 ? tracks[index] : what === 1 ? owners[index]?.track : null
    if (track) {
      track.lanes.push(what, what === 0 ? 0 : owners[index].index, param, count)
      track.points.push(plan.subarray(point, point + count * 2))
    }
    point += count * 2
  }
  return tracks.filter(({ row, clips, notes }) => row[3] && row[4] === 0 && (clips.length || notes.length))
}

function stem(plan, { row, devices, params, slots, clips, notes, lanes, points }) {
  const header = plan.slice(0, 20)
  header.set([1, 1, devices.length / 6, params.length, slots.length, 0], 7)
  header[15] = clips.length / 9
  header[16] = notes.length / 4
  header[17] = lanes.length / 4
  header[18] = points.reduce((n, data) => n + data.length / 2, 0)
  const parts = [header, row, devices, params, slots, clips, [header[16]], notes, lanes, ...points]
  const words = new Float64Array(parts.reduce((n, part) => n + part.length, 0))
  let at = 0
  for (const part of parts) {
    words.set(part, at)
    at += part.length
  }
  words[25] = 1 // route the sole track directly to main
  return words
}

// Keep sampler slots available throughout, and clip sources only from first to last use.
function schedule(plan, rate, frames) {
  const uses = new Map()
  const edges = new Set()
  const slots = 20 + plan[8] * 6 + plan[9] * 6 + plan[10]
  for (const id of plan.subarray(slots, slots + plan[11])) {
    if (id) uses.set(id, { id, start: 0, end: Infinity })
  }
  const clips = slots + plan[11] + plan[12] * 4
  for (let i = 0; i < plan[15]; i++) {
    const at = clips + 9 * i
    if (!plan[20 + plan[at] * 6 + 3]) continue
    const id = plan[at + 1]
    const start = Math.round(plan[at + 2] * rate + 0.0001)
    const end = Math.min(frames, Math.round((plan[at + 2] + plan[at + 4]) * rate + 0.0001))
    edges.add(start).add(end)
    const use = uses.get(id)
    if (use) {
      use.start = Math.min(start, use.start)
      use.end = Math.max(end, use.end)
    } else uses.set(id, { id, start, end })
  }
  return {
    begin: [...uses.values()].sort((a, b) => a.start - b.start),
    drop: [...uses.values()].sort((a, b) => a.end - b.end),
    edges: Float64Array.from(edges).sort(),
  }
}

async function load(engine, id, sample) {
  const data = await sample(id)
  if (!data) return // A missing source is silent in the engine and may trigger an unheard-track finding.
  const { channels } = data
  if (!engine.begin(id, channels.length, channels[0].length)) throw Error('Too much audio to check this mix')
  for (const { at, parts } of chunks(channels)) {
    if (!engine.write(id, at, parts)) throw Error('Could not load audio for the mix check')
  }
}

/** Run on a private snapshot. The caller may terminate this worker at any point. */
export async function checkMix({ plan, rate, wasm, analyser, sample, progress }) {
  if (plan[0] !== 2 || !wholePlan(plan)) throw Error('Mix checks need a whole plan')
  const frames = Math.round(planSeconds(plan) * rate)
  if (!frames) return new TextEncoder().encode('[]')
  const mix = mixPlan(plan)
  const tracks = streams(mix)
  const engine = new Engine(new WebAssembly.Module(wasm), rate)
  const x = instantiate(analyser)
  const h = x.advice_open(rate)
  if (!h) throw Error('Unsupported sample rate')
  let nextUpdate = 0
  try {
    for (let i = 0; i <= tracks.length; i++) {
      const track = tracks[i - 1]
      const words = track ? stem(mix, track) : mix
      const { begin, drop, edges } = schedule(words, rate, frames)
      if (!lend(x, [edges], (p, n) => x.advice_begin(h, track ? track.row[0] : 0, p, n))) {
        throw Error('Could not start the mix check')
      }
      if (i) {
        engine.x.bl_close(engine.handle)
        engine.handle = engine.x.bl_open(rate)
      }
      let first = 0
      let last = 0
      let latency = 0
      for (let at = 0; at < frames + latency;) {
        const size = Math.min(BLOCK, frames + latency - at)
        while (first < begin.length && begin[first].start < at + size) await load(engine, begin[first++].id, sample)
        if (!at) {
          const code = engine.plan(words)
          if (code || !engine.x.bl_play(engine.handle, 0)) throw Error(`Could not render the mix (code ${code})`)
          latency = engine.x.bl_latency(engine.handle)
        }
        engine.render(size)
        // Align clip edges and findings to the timeline, even with a lookahead limiter.
        const skip = Math.min(size, Math.max(0, latency - at))
        const channels = [engine.left.subarray(skip), engine.right.subarray(skip)]
        if (skip < size && !lend(x, channels, (...args) => x.advice_feed(h, ...args))) {
          throw Error('Invalid audio in the mix')
        }
        while (last < drop.length && drop[last].end <= at + size) engine.x.bl_sample_drop(engine.handle, drop[last++].id)
        if (performance.now() >= nextUpdate) {
          progress((i + Math.max(0, at - latency) / frames) / (tracks.length + 1))
          nextUpdate = performance.now() + 80
        }
        at += size
      }
      if (!x.advice_finish(h)) throw Error('Could not finish a mix check')
    }
    return pull(x, Uint8Array, (p, n) => x.advice_report(h, p, n))
  } finally {
    x.advice_close(h)
    engine.x.bl_close(engine.handle)
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  let deliver
  self.onmessage = async ({ data }) => {
    if ('sample' in data) return deliver(data.sample)
    try {
      const response = await fetch(new URL('./advice.wasm', import.meta.url))
      if (!response.ok) throw Error('Could not load the mix analyser')
      const result = await checkMix({
        ...data,
        analyser: await WebAssembly.compile(await response.arrayBuffer()),
        progress: (progress) => self.postMessage({ progress }),
        sample: (id) => new Promise((resolve) => {
          deliver = resolve
          self.postMessage({ id })
        }),
      })
      self.postMessage({ result }, [result.buffer])
    } catch (error) {
      self.postMessage({ error: error.message })
    }
  }
}
