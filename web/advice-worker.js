// One offline engine, one analyser, no rendered tracks kept. Only the main thread owns the sample store.
import { Engine } from './engine.js'
import { changesAt, chunks, followedRow, instantiate, lend, mixPlan, planSeconds, pull, wholePlan } from './wasm.js'
import { fetchPart } from './late.js'

const BLOCK = 4096
// A device's role without the branch of a Split that it is in.
const roleOf = (word) => Math.abs(word) % 65536

// Like stem export, take tracks after their faders and before buses and the main chain.
// Keep their instruments, effects, sample assignments and notes from the whole plan. The changes of the tempo and the
// tuning end each plan as they end the song's.
function streams(plan) {
  const tracks = Array.from({ length: plan[8] }, (_, i) => ({
    index: i, row: plan.subarray(20 + 6 * i, 26 + 6 * i),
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
      if (roleOf(device[2]) > 1) track.keyed = true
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
    // The sound of plugins on the main track belongs to no track.
    tracks[plan[at]]?.clips.push(0, ...plan.subarray(at + 1, at + 9))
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
  const parts = [header, row, devices, params, slots, clips, [header[16]], notes, lanes, ...points, plan.subarray(changesAt(plan))]
  const words = join(parts)
  words[25] = 1 // route the sole track directly to main
  return words
}

function join(parts) {
  const words = new Float64Array(parts.reduce((n, part) => n + part.length, 0))
  let at = 0
  for (const part of parts) {
    words.set(part, at)
    at += part.length
  }
  return words
}

// A sidechain can run through groups and other devices. Keep their original row numbers and
// routing, but send only this track to the output, or with `rest` everything but this track. Remove Main's devices and automation.
export function keyedStem(plan, index, rest = false) {
  const devices = 20 + plan[8] * 6
  const params = devices + plan[9] * 6
  const slots = params + plan[10]
  const sends = slots + plan[11]
  const clipsEnd = sends + plan[12] * 4 + plan[15] * 9
  const lanes = clipsEnd + plan[8] + plan[16] * 4
  // The sound of plugins on the main track comes last.
  const mainClip = plan[15] > 0 && plan[clipsEnd - 9] === plan[8]
  const rows = plan.slice(0, devices)
  rows[7] = 1
  if (mainClip) rows[15]--
  for (let i = 0; i < plan[8]; i++) {
    const at = 20 + 6 * i
    if (rest) {
      if (i === index) rows[at + 3] = 0
    } else if (i === index) rows[at + 5] = plan[8]
    else if (rows[at + 5] === plan[8]) rows[at + 3] = 0
  }
  // Devices are ordered by owner, so Main's are last.
  for (let i = devices; i < params; i += 6) {
    if (plan[i + 1] !== plan[8]) continue
    rows[9]--
    rows[10] -= plan[i + 4]
    rows[11] -= plan[i + 5]
  }
  const kept = []
  const points = []
  let point = lanes + 4 * plan[17]
  for (let i = lanes; i < lanes + 4 * plan[17]; i += 4) {
    const [what, target, param, count] = plan.subarray(i, i + 4)
    // The chords of the song are a lane of the main track, too.
    if ((what === 0 && target === plan[8] && param !== 4) || (what === 1 && target >= rows[9])) {
      rows[17]--
      rows[18] -= count
    } else {
      kept.push(plan.subarray(i, i + 4))
      points.push(plan.subarray(point, point + count * 2))
    }
    point += count * 2
  }
  return join([rows, plan.subarray(devices, devices + rows[9] * 6), plan.subarray(params, params + rows[10]),
    plan.subarray(slots, slots + rows[11]), plan.subarray(sends, clipsEnd - (mainClip ? 9 : 0)), plan.subarray(clipsEnd, lanes), ...kept, ...points, plan.subarray(changesAt(plan))])
}

// Keep sampler slots available throughout, and clip sources only from first to last use.
export function schedule(plan, rate, frames, source) {
  const uses = new Map()
  const edges = new Set()
  const keys = new Set()
  const devices = 20 + plan[8] * 6
  for (let i = 0; i < plan[9]; i++) {
    const key = followedRow(plan.subarray(devices + i * 6, devices + i * 6 + 6))
    if (key >= 0) keys.add(key)
  }
  const slots = devices + plan[9] * 6 + plan[10]
  for (const id of plan.subarray(slots, slots + plan[11])) {
    if (id) uses.set(id, { id, start: 0, end: Infinity })
  }
  const clips = slots + plan[11] + plan[12] * 4
  for (let i = 0; i < plan[15]; i++) {
    const at = clips + 9 * i
    const row = 20 + plan[at] * 6
    const heard = plan[at] === plan[8] || plan[row + 3]
    if (!heard && !keys.has(plan[at])) continue
    const id = plan[at + 1]
    const start = Math.round(plan[at + 2] * rate + 0.0001)
    const end = Math.min(frames, Math.round((plan[at + 2] + plan[at + 4]) * rate + 0.0001))
    if (heard && (!source || plan[row] === source)) edges.add(start).add(end)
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

/** Renders a plan from the start, offline, and gives its sound to `feed` in pieces of up to `BLOCK` frames. */
export async function renderPlan(engine, words, { begin, drop }, { frames, sample, feed, progress }) {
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
    if (skip < size) feed([engine.left.subarray(skip), engine.right.subarray(skip)])
    while (last < drop.length && drop[last].end <= at + size) engine.x.bl_sample_drop(engine.handle, drop[last++].id)
    progress(Math.max(0, at - latency) / frames)
    at += size
  }
}

/**
 * Run on a private snapshot. The caller may terminate this worker at any point.
 * `calls` names the functions of the analyser: `advice` for the check, `advice_balance` for a first balance.
 */
export async function checkMix({ plan, rate, wasm, analyser, sample, progress, calls = 'advice', onClashes }) {
  if (!(plan[0] === 2 || plan[0] === 3) || !wholePlan(plan)) throw Error('Mix checks need a whole plan')
  const frames = Math.round(planSeconds(plan) * rate)
  if (!frames) {
    if (onClashes) onClashes('[]')
    return new TextEncoder().encode('[]')
  }
  const mix = mixPlan(plan)
  const tracks = streams(mix)
  const engine = new Engine(new WebAssembly.Module(wasm), rate)
  const x = instantiate(analyser)
  const h = x[`${calls}_open`](rate)
  if (!h) throw Error('Unsupported sample rate')
  let nextUpdate = 0
  try {
    for (let i = 0; i <= tracks.length; i++) {
      const track = tracks[i - 1]
      const words = !track ? mix : track.keyed ? keyedStem(mix, track.index) : stem(mix, track)
      const { begin, drop, edges } = schedule(words, rate, frames, track?.row[0])
      if (!lend(x, [edges], (p, n) => x[`${calls}_begin`](h, track ? track.row[0] : 0, p, n))) {
        throw Error('Could not start the mix check')
      }
      if (i) {
        engine.x.bl_close(engine.handle)
        engine.handle = engine.x.bl_open(rate)
      }
      await renderPlan(engine, words, { begin, drop }, {
        frames, sample,
        feed: (channels) => {
          if (!lend(x, channels, (...args) => x[`${calls}_feed`](h, ...args))) throw Error('Invalid audio in the mix')
        },
        progress: (part) => {
          if (performance.now() < nextUpdate) return
          progress((i + part) / (tracks.length + 1))
          nextUpdate = performance.now() + 80
        },
      })
      if (!x[`${calls}_finish`](h)) throw Error('Could not finish a mix check')
    }
    const report = pull(x, Uint8Array, (p, n) => x[`${calls}_report`](h, p, n))
    if (onClashes && calls === 'advice') {
      const clashBytes = pull(x, Uint8Array, (p, n) => x.advice_clashes(h, p, n))
      onClashes(new TextDecoder().decode(clashBytes))
    }
    return report
  } finally {
    x[`${calls}_close`](h)
    engine.x.bl_close(engine.handle)
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  let deliver
  self.onmessage = async ({ data }) => {
    if ('sample' in data) return deliver(data.sample)
    try {
      const response = await fetchPart(new URL('./advice.wasm', import.meta.url))
      if (!response.ok) throw Error('Could not load the mix analyser')
      let clashes = '[]'
      const result = await checkMix({
        ...data,
        analyser: await WebAssembly.compile(await response.arrayBuffer()),
        progress: (progress) => self.postMessage({ progress }),
        onClashes: (json) => { clashes = json },
        sample: (id) => new Promise((resolve) => {
          deliver = resolve
          self.postMessage({ id })
        }),
      })
      self.postMessage({ result, clashes }, [result.buffer])
    } catch (error) {
      self.postMessage({ error: error.message })
    }
  }
}
