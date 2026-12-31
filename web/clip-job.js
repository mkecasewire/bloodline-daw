import { lend, pull } from './wasm.js'
import { workerFault } from './late.js'

// The built-in phase tool also uses this module as its worker entry point.
// postMessage copied the input, so the original is still available for Before.
if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = ({ data: { channels, offset, dur } }) => {
    for (const channel of channels) {
      for (let i = 0; i < channel.length; i++) channel[i] = -channel[i]
    }
    postMessage({ channels, offset, dur }, channels.map((c) => c.buffer))
  }
}

function validAudio({ channels, offset, dur, rate }) {
  return Array.isArray(channels) && (channels.length === 1 || channels.length === 2) &&
    channels.every((c) => c instanceof Float32Array && c.length > 0 && c.length === channels[0].length) &&
    Number.isFinite(rate) && rate >= 8000 && rate <= 192000 && Number.isFinite(offset) && offset >= 0 &&
    Number.isFinite(dur) && dur >= 0.001 && offset + dur <= channels[0].length / rate
}

/** The same audio with an end that rounding has put a hair behind that of its recording back inside. */
function inside(audio) {
  const over = audio?.offset + audio?.dur - audio?.channels?.[0]?.length / audio?.rate
  return over > 0 && over < 1e-6 ? { ...audio, dur: audio.dur - over - 1e-9 } : audio
}

/** Run one clip tool at a time. Only Apply creates a sample in the project. */
export function createClipJobs({ read, sample, importSample, replace, progress, report, notes, forget = () => {} }) {
  const tools = new Map([['invert', new URL(import.meta.url)]])
  // Those that get the recording and give the result in pieces, in memory that goes back and forth, because copying a long one at once stops the page.
  const inPieces = new Set()
  let current = null
  // What went wrong last. It is taken back once a tool works again.
  let fault = ''

  // Which of several clips a message is about.
  const named = (job, message) => job.name ? `${job.name}: ${message}` : message

  function failed(message) {
    fault = message
    report(message)
  }

  function stop() {
    const job = current
    if (!job) return
    current = null
    job.worker?.terminate()
    job.resolve(false)
    progress(-1)
  }

  async function run(job, settings, part) {
    const url = tools.get(job.tool)
    if (!url) throw Error('Unknown clip tool')
    const source = inside(await read(job.clip))
    if (job !== current) return
    if (!source || !validAudio(source)) throw Error('The clip audio is missing')
    if (settings?.edit === 'Repair gaps') settings = { ...settings, gaps: source.gaps }
    job.before = { ...source, settings }
    // A tool on several clips works on more of the recording than this one plays, up to all of it.
    // It is another one, which the clip does not play, for the original of covered places.
    const whole = part?.sample ? { ...source, ...(await sample(part.sample) ?? { channels: [] }) } : source
    if (job !== current) return
    const range = part ? inside({ ...whole, offset: part.from, dur: part.dur }) : source
    if (!validAudio(range)) throw Error('The clip audio is missing')
    const { rate, dur } = range
    let { channels, offset } = range
    // Words are covered in the original again, not in what was made of it before.
    if (settings.original) {
      const original = await sample(settings.original.sample)
      if (job !== current) return
      if (original?.rate !== rate || original.channels.length !== channels.length) throw Error('The original recording is missing')
      channels = original.channels
      offset = settings.original.offset
    }
    const worker = job.worker = new Worker(url, { type: 'module' })
    const fail = (message) => {
      if (job !== current || job.after) return
      stop()
      failed(named(job, message))
    }
    worker.onerror = (event) => fail(workerFault(event))
    worker.onmessageerror = () => fail('Could not read the clip tool result')
    worker.onmessage = ({ data }) => {
      if (job !== current || job.after) return
      if (data?.nothing && part?.others) {
        // The app leaves this clip out when it gets the same recording back.
        job.after = { ...job.before, nothing: true }
        worker.terminate()
        job.worker = null
        // Nobody sees the original of covered places.
        if (!part.sample) report(named(job, `${data.error}. It is left as it was.`))
        job.resolve(true)
        return progress(1)
      }
      if (data?.error) return fail(data.error)
      if (Number.isFinite(data?.progress)) {
        // Reserve 1 for a result that can actually be heard and applied.
        if (data.progress >= 0 && data.progress < 1) progress(data.progress)
        return
      }
      if (data?.found) return notes(job.clip, data.found)
      if (data?.parts) {
        const { parts, made, need } = data
        if (made) {
          job.pieces ??= parts.map(() => new Float32Array(made.frames))
          parts.forEach((part, i) => job.pieces[i].set(part.subarray(0, made.count), made.at))
        }
        if (need) parts.forEach((part, i) => part.set(channels[i].subarray(...need)))
        return worker.postMessage({ parts }, parts.map((c) => c.buffer))
      }
      const made = data && inside({ channels: data.channels ?? job.pieces, offset: data.offset, dur: data.dur, rate })
      if (!made || !validAudio(made)) return fail('The clip tool returned invalid audio')
      job.after = { ...job.before, ...made }
      // Heard and shown is only the clip.
      if (part) Object.assign(job.after, inside({ ...job.after, offset: Math.max(0, made.offset + source.offset - part.from), dur: source.dur }))
      worker.terminate()
      job.worker = null
      if (data.notes) notes(job.clip, data.notes)
      if (fault) forget(fault)
      fault = ''
      if (data.message) report(named(job, data.message))
      job.resolve(true)
      progress(1)
    }
    if (inPieces.has(job.tool)) worker.postMessage({ settings, rate, count: channels.length, frames: channels[0].length, offset, dur })
    else worker.postMessage({ settings, rate, channels, offset, dur })
  }

  function start({ tool, clip, settings, part, track = '' }) {
    stop()
    return new Promise((resolve) => {
      const job = current = { tool, clip, track, resolve, name: part?.name }
      progress(0)
      run(job, settings, part).catch((error) => {
        if (job !== current) return
        stop()
        failed(named(job, error.message))
      })
    })
  }

  // Pass the result seen at the time of clicking Apply if the host queues imports.
  async function apply(result = current?.after) {
    const job = current
    if (!result || result !== job?.after || job.applying) return false
    job.applying = true
    progress(0)
    let imported
    try {
      const { rate, channels, offset, dur } = result
      const sample = { rate, channels }
      const name = result.settings?.name ?? (job.tool === 'invert' ? 'Turn upside down' : job.tool)
      imported = result.nothing ? { id: result.sample } : await importSample(job.track ? `${job.track} - ${name}` : name, sample)
      if (job !== current || !imported?.id || !replace(job.clip, imported.id, offset, dur, result.nothing ? null : sample)) {
        throw Error('The clip could not be replaced')
      }
      stop()
      return true
    } catch (error) {
      imported?.cancel?.()
      if (job === current) {
        job.applying = false
        progress(1)
        failed(named(job, error.message))
      }
      return false
    }
  }

  return {
    register(tool, workerUrl, pieces = false) {
      tools.set(tool, workerUrl)
      if (pieces) inPieces.add(tool)
    },
    start, stop, apply,
    get clip() { return current?.clip },
    get before() { return current?.before },
    get after() { return current?.after },
  }
}

/**
 * Multiplies `channels`, which begin at second `from` of a recording, with a level line: `[second, level, ...]`. It goes straight
 * from point to point and holds before the first and after the last.
 */
export function shapeLevel(channels, rate, from, line) {
  if (!line.length) return
  const last = line.length - 2
  for (const data of channels) {
    let k = 0
    for (let i = 0; i < data.length; i++) {
      const at = from + i / rate
      while (k <= last && line[k] <= at) k += 2
      if (k === 0) data[i] *= line[1]
      else if (k > last) data[i] *= line[last + 1]
      else data[i] *= line[k - 1] + (line[k + 1] - line[k - 1]) * (at - line[k - 2]) / (line[k] - line[k - 2])
    }
  }
}

// The line of a clip on the result of a tool, as the app moves it there: with the sound, and turned around by Reverse.
export function lineAfter({ line, offset, dur }, after) {
  const points = []
  const turned = after.settings?.edit === 'Reverse'
  for (let i = 0; i < line.length; i += 2) {
    const part = (line[i] - offset) / dur
    points.push([after.offset + (turned ? 1 - part : part) * after.dur, line[i + 1]])
  }
  return (turned ? points.reverse() : points).flat()
}

// Preview only the part used by the clip, with its level, level line and fades. Neither
// the source recording nor the audio retained for Apply may be modified.
// `settings.hear` is the part of the clip to listen to, in seconds.
function audible({ rate, channels, offset, dur, gain, fadeIn, fadeOut, line, settings }) {
  const start = Math.round(offset * rate)
  const length = Math.min(channels[0].length - start, Math.round(dur * rate))
  const rise = Math.min(length, Math.round(fadeIn * rate))
  const fall = Math.min(length - rise, Math.round(fadeOut * rate))
  return { rate, channels: channels.map((channel) => {
    const part = channel.slice(start, start + length)
    for (let i = 0; i < length; i++) {
      const envelope = i < rise ? i / rise : i > length - fall ? (length - i) / fall : 1
      part[i] *= gain * envelope
    }
    shapeLevel([part], rate, start / rate, line)
    return settings?.hear ? part.slice(Math.round(settings.hear[0] * rate), Math.round(settings.hear[1] * rate)) : part
  }) }
}

// What a repair took away: before minus after, which is what the ear should find to be only the fault.
export function removed(before, after) {
  const part = (c) => after.channels[Math.min(c, after.channels.length - 1)]
  return { rate: before.rate, channels: before.channels.map((data, c) => data.map((x, i) => x - (part(c)[i] ?? 0))) }
}

/** Connect the app's clip requests to the worker, sample store and existing preview player. */
export function connectClipJobs({ ui, store, importSample, enqueue, report, forget }) {
  // Negative IDs are private to the preview player and never enter the project.
  let listening = 0
  function source(x, handle, clip) {
    return pull(x, Float64Array, (ptr, n) => x.app_clip_source(handle, clip, ptr, n))
  }

  const jobs = createClipJobs({
    report,
    forget,
    sample: (id) => store.sample(id),
    async read(clip) {
      const { exports: x, handle } = ui()
      const [sample, offset, dur, fadeIn, fadeOut, gain, ...line] = source(x, handle, clip)
      const gaps = sample && pull(x, Float64Array, (ptr, n) => x.app_sample_gaps(handle, sample, ptr, n))
      const audio = sample && await store.sample(sample)
      return audio && { ...audio, sample, offset, dur, fadeIn, fadeOut, gain, line, gaps }
    },
    async importSample(name, sample) {
      const id = await importSample(name, sample)
      return { id, cancel: () => ui().exports.app_import_cancel(ui().handle, id) }
    },
    replace(clip, id, offset, dur, sample) {
      const { exports: x, handle } = ui()
      const [original, from, length] = source(x, handle, clip)
      const before = jobs.before
      if (original !== before.sample || from !== before.offset || length !== before.dur) return false
      if (!x.app_job_request(handle, 0, 0) || !x.app_clip_replace(handle, clip, id, offset, dur)) return false
      if (sample) {
        const marks = movedGaps(before, jobs.after, id)
        if (marks.length) lend(x, [Float64Array.from(marks)], (ptr, n) => x.app_use_gaps(handle, ptr, n))
        store.putSample(id, sample)
      }
      return true
    },
    // What "Correct pitch", "Remove a sound", "Tidy a voice" or "Cover a word" heard, for their panels.
    notes(clip, rows) {
      const { exports: x, handle } = ui()
      lend(x, [rows], (ptr, n) => x.app_tune_notes(handle, clip, ptr, n) || x.app_paint_found(handle, clip, ptr, n) || x.app_voice_found(handle, clip, ptr, n) || x.app_cover_found(handle, clip, ptr, n))
    },
    progress(value) {
      const { exports: x, handle, wake } = ui()
      if (value < 0) listening = 0
      x.app_job(handle, value)
      wake()
    },
  })

  const after = () => ({ ...jobs.after, line: lineAfter(jobs.before, jobs.after) })

  return {
    register: jobs.register,
    get clip() { return jobs.clip },
    get after() { return jobs.after },
    audioStore: {
      sample(id) {
        if (id === -1) return audible(jobs.before)
        if (id === -2) return audible(after())
        if (id === -3) return removed(audible(jobs.before), audible(after()))
        return store.sample(id)
      },
    },
    select(preview, file) {
      // Closing the panel or deleting its clip also invalidates an outstanding read.
      if (jobs.clip && !ui().exports.app_job_request(ui().handle, 0, 0)) jobs.stop()
      preview.select(listening || file)
    },
    perform(effect, argument, preview) {
      preview.stop()
      listening = 0
      if (effect === 68) return jobs.stop()
      if (effect === 69) {
        if ((argument === 1 && jobs.before) || ((argument === 2 || argument === 3) && jobs.after)) {
          listening = -argument
          preview.select(listening)
          preview.play()
        }
        return
      }
      if (argument === 1) {
        const result = jobs.after
        if (result) enqueue(() => jobs.apply(result))
        return
      }
      const { exports: x, handle } = ui()
      const bytes = pull(x, Uint8Array, (ptr, n) => x.app_job_request(handle, ptr, n))
      if (bytes.length) jobs.start(JSON.parse(new TextDecoder().decode(bytes)))
    },
  }
}

/** Project recording times into the result, including a reversed or stretched clip. */
export function movedGaps(before, after, id) {
  const rows = []
  if (before.settings?.edit === 'Repair gaps') return rows
  const scale = after.dur / before.dur
  for (let i = 0; i < before.gaps.length; i += 2) {
    const start = before.gaps[i] - before.offset
    const lo = Math.max(0, start)
    const hi = Math.min(before.dur, start + before.gaps[i + 1])
    if (hi <= lo) continue
    const at = before.settings?.edit === 'Reverse' ? before.dur - hi : lo
    rows.push([id, after.offset + at * scale, (hi - lo) * scale])
  }
  // The timeline paints from left to right. Reverse can put the last gap first.
  return rows.sort((a, b) => a[1] - b[1]).flat()
}
