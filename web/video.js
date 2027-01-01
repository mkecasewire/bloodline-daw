// Only the picture follows the transport. All positions are seconds except for the two performance clock readings.

// Up to 40 ms is ordinary drift. Beyond that, a 20% correction can recover
// another 80 ms in 400 ms without interrupting the decoder.
// A seek can finish before the media clock starts. Give it time to run before seeking again.
const SEEK_ERROR = 0.12
const REPORT_SECONDS = 1 / 30

/** Decide what to do on this report. A seek in flight finishes before we act on the newest target. */
export function videoStep({ position, playing, at, fps }, now, offset, video, lastSeek = {}) {
  const { held, seekLead = 0, ended = -Infinity } = lastSeek
  const { currentTime, duration, paused, seeking } = video
  const time = position - offset + (playing ? (now - at) / 1000 : 0)
  const play = playing && time >= 0 && time < duration
  // A stopped picture is the one the frame clock names. Aim at its middle: files round the beginnings of frames.
  const aim = !playing && fps && time >= 0 ? (Math.round(time * fps) + 0.5) / fps : time
  const target = Math.max(0, Math.min(duration, aim))
  const error = target - currentTime
  if (!play) {
    // Remember the requested position, since currentTime can be rounded even after an accurate seek.
    return { play, rate: 1, seek: !seeking && target !== held && error !== 0 ? target : null }
  }
  if (seeking) return { play, rate: 1, seek: null }
  // After a quicker seek than expected the picture is early. Hold it: another seek would take longer.
  if (!paused && error < -SEEK_ERROR && -error < seekLead) return { play, rate: 0, seek: null }
  const settling = now - ended < 400
  if (Math.abs(error) > (settling ? 0.2 : SEEK_ERROR) || (paused && error !== 0)) {
    // A second jump forward during recovery can mean the clock stayed frozen
    // after decoding. Budget more startup time on that retry.
    const lead = settling && error > 0.2 && error < 0.5 ? Math.max(0.15, seekLead) : seekLead
    return { play, rate: 1, seek: target + lead < duration ? target + lead : target }
  }
  const limit = Math.abs(error) > 0.041 ? 0.2 : 0.05
  const correction = Math.abs(error) < 0.003 ? 0 : Math.max(-limit, Math.min(limit, 6 * error))
  return { play, rate: 1 + correction, seek: null }
}

/** Own one video element. Report errors as text to the page. Opening another file keeps the transport and offset. */
export function createVideo({ element, onProblem }) {
  let report = { position: 0, playing: false, at: 0 }
  let offset = 0
  let url = null
  let held = null
  let name
  let seekStart
  let ended
  let seekLead = REPORT_SECONDS
  let blocked = false

  function sought() {
    // A slow decoder otherwise spends all its time chasing the clock. Allow for the last
    // seek on the next jump, up to 2 s so a single long stall cannot throw us far ahead.
    if (seekStart !== undefined) {
      ended = performance.now()
      seekLead = Math.min(2, (ended - seekStart) / 1000 + REPORT_SECONDS)
      seekStart = undefined
    }
    sync()
  }

  function sync() {
    if (!url || !element.readyState || !Number.isFinite(element.duration)) return
    const now = performance.now()
    const { play, rate, seek } = videoStep(report, now, offset, element, { held, seekLead, ended })
    if (!play && !element.paused) element.pause()
    if (play) held = null
    if (seek !== null) {
      seekStart = now
      element.currentTime = seek
      if (!play) held = seek
    }
    if (element.playbackRate !== rate) element.playbackRate = rate
    if (!report.playing) blocked = false
    if (play && element.paused && !blocked) {
      const source = url
      element.play().catch((error) => {
        // A stop or a file change can interrupt play before the first frame arrives.
        if (source !== url || error.name === 'AbortError') return
        if (error.name !== 'NotAllowedError') return failed()
        // Asking again on every report would repeat the refusal. Wait for the next press of play.
        if (!blocked) onProblem(`Could not start “${name}”. Stop the song and play it again.`)
        blocked = true
      })
    }
  }

  function failed() {
    const message = `Cannot play “${name}”. Try a video format Bloodline supports.`
    close()
    onProblem(message)
  }

  function loaded() {
    if (!element.videoWidth) failed()
    // A streamed recording stores no length. Seeking past its end makes the browser find it; then sought() syncs.
    else if (element.duration === Infinity) element.currentTime = Number.MAX_SAFE_INTEGER
    else sync()
  }

  function close() {
    if (!url) return
    element.removeEventListener('loadedmetadata', loaded)
    element.removeEventListener('seeked', sought)
    element.removeEventListener('error', failed)
    element.pause()
    element.playbackRate = 1
    element.removeAttribute('src')
    element.load()
    URL.revokeObjectURL(url)
    url = null
    held = null
    seekStart = undefined
    ended = undefined
    blocked = false
    name = undefined
  }

  return {
    /** Let the browser read only the ranges it needs from the original file. */
    open(file) {
      close()
      seekLead = REPORT_SECONDS
      name = file.name
      url = URL.createObjectURL(file)
      element.muted = true
      // Muted sound needs no pitch correction when we vary the playback rate.
      element.preservesPitch = false
      element.playsInline = true
      element.addEventListener('loadedmetadata', loaded)
      element.addEventListener('seeked', sought)
      element.addEventListener('error', failed)
      element.src = url
    },

    close,

    setOffset(seconds) {
      offset = seconds
      sync()
    },

    /** Stamp the engine report with at = performance.now() when it reaches the page. The last fps given stays. */
    follow({ position, playing, at, fps = report.fps }) {
      report = { position, playing, at, fps }
      sync()
    },
  }
}

// decodeAudioData needs the entire file. Limit the encoded copy independently of playback.
// Also budget about 22 MiB per stereo minute at 48 kHz for the result, plus decoder workspace.
const MAX_AUDIO_FILE = 128 * 1024 * 1024

/** Decode a local video's sound for the sample store. Reject with a message the page can display. */
export async function extractAudio(file) {
  if (file.size > MAX_AUDIO_FILE) throw Error(`“${file.name}” exceeds the 128 MiB limit for extracting sound.`)
  try {
    const rate = 48000
    let buffer = await new OfflineAudioContext(2, 1, rate).decodeAudioData(await file.arrayBuffer())
    if (buffer.numberOfChannels > 2) {
      const mix = new OfflineAudioContext(2, buffer.length, rate)
      const source = mix.createBufferSource()
      source.buffer = buffer
      source.connect(mix.destination)
      source.start()
      buffer = await mix.startRendering()
    }
    return {
      rate: buffer.sampleRate,
      channels: Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)),
    }
  } catch (error) {
    throw Error(`“${file.name}” has no audio Bloodline can decode.`, { cause: error })
  }
}

// The player never seeks for the strip. A second decoder reads one thumbnail at a time while the page is idle.
const WIDTH = 72
const HEIGHT = 40
const MAX_PICTURES = 256
const MAX_CUTS = 8192

/** File seconds at successive tile edges come from the song's tempo map, including ramps. */
export function pictureTiles(edges, startX, duration, fps) {
  const tiles = []
  for (let i = 0; i + 1 < edges.length; i++) {
    const from = edges[i], to = edges[i + 1]
    if (to <= 0 || from >= duration || to <= from) continue
    const x = i * WIDTH
    const left = Math.max(x, Math.round(startX))
    const right = x + Math.round(WIDTH * Math.min(1, (duration - from) / (to - from)))
    if (right > left) tiles.push({ x: left, width: right - left, frame: Math.max(0, Math.floor(from * fps)) })
  }
  return tiles
}

// Mean change per colour channel. Sampling every seventh pixel covers different columns on each line.
function difference(a, b) {
  let sum = 0, count = 0
  for (let i = 0; i < a.length; i += 28) {
    sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
    count += 3
  }
  return sum / count
}

/** Locate a hard cut between two samples. Check adjacent pictures to rule out slow fades and camera moves. */
export async function pictureCut(first, last, read) {
  let a = await read(first), b = await read(last)
  if (difference(a, b) < 48) return null
  while (last - first > 1) {
    const mid = Math.floor((first + last) / 2)
    const sample = await read(mid)
    if (difference(a, sample) < difference(b, sample)) {
      first = mid
      a = sample
    } else {
      last = mid
      b = sample
    }
  }
  return difference(a, b) >= 48 ? last : null
}

/** A cache for one file, independent of its length. */
export function pictureCache() {
  const frames = new Map()
  return {
    get(frame) {
      const hit = frames.get(frame)
      if (hit) {
        frames.delete(frame)
        frames.set(frame, hit)
      }
      return hit
    },
    keep(frame, image) {
      frames.set(frame, image)
      if (frames.size > MAX_PICTURES) frames.delete(frames.keys().next().value)
    },
    get size() { return frames.size },
  }
}

function idle() {
  return new Promise((done) => {
    if (globalThis.requestIdleCallback) requestIdleCallback(done)
    else setTimeout(done, 24)
  })
}

function decoder(file, fps) {
  const source = URL.createObjectURL(file)
  const video = document.createElement('video')
  const mini = document.createElement('canvas')
  mini.width = WIDTH
  mini.height = HEIGHT
  const ctx = mini.getContext('2d', { willReadFrequently: true })
  const cache = pictureCache()
  let cancel, closed = false
  function wait(event) {
    return new Promise((resolve, reject) => {
      function end(error) {
        video.removeEventListener(event, loaded)
        video.removeEventListener('error', failed)
        cancel = undefined
        if (error) reject(error)
        else resolve()
      }
      const loaded = () => end()
      const failed = () => end(Error('Could not read the video pictures.'))
      cancel = failed
      video.addEventListener(event, loaded)
      video.addEventListener('error', failed)
    })
  }
  video.muted = true
  video.preload = 'auto'
  const ready = wait('loadeddata').then(() => true, () => false)
  video.src = source
  return {
    ready, video, fps, cache,
    async read(frame) {
      if (closed) throw Error('Video closed')
      const hit = cache.get(frame)
      if (hit) return hit.data
      const target = Math.min((frame + 0.5) / fps, Math.max(0, video.duration - 0.001))
      // A seek can finish while drawImage still sees the preceding frame. Listen before
      // seeking because the compositor can also deliver the new frame before seeked.
      let callback, timer
      const shown = new Promise(resolve => {
        if (!video.requestVideoFrameCallback) return
        function presented(_, { mediaTime }) {
          if (Math.abs(mediaTime - target) <= 1 / fps) resolve()
          else callback = video.requestVideoFrameCallback(presented)
        }
        callback = video.requestVideoFrameCallback(presented)
      })
      try {
        const seek = wait('seeked')
        video.currentTime = target
        await seek
        // A seek within one source frame may present nothing new. Allow another
        // paint cycle on older browsers and bound the wait on a hidden page.
        const fallback = new Promise(resolve => {
          timer = setTimeout(resolve, 250)
          if (!video.requestVideoFrameCallback) requestAnimationFrame(() => requestAnimationFrame(resolve))
        })
        await Promise.race([shown, fallback])
      } finally {
        clearTimeout(timer)
        if (callback !== undefined) video.cancelVideoFrameCallback(callback)
      }
      if (closed) throw Error('Video closed')
      ctx.drawImage(video, 0, 0, WIDTH, HEIGHT)
      const image = ctx.getImageData(0, 0, WIDTH, HEIGHT)
      cache.keep(frame, image)
      return image.data
    },
    close() {
      closed = true
      cancel?.()
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(source)
    },
  }
}

/** Look in order from the requested frame. Cached empty intervals are as useful as known cuts.
 * Stop at the first cut or the end. A new view, file or frame rate cancels this job. */
export async function nextPictureCut({ fps, read }, duration, from, cuts, checked, current, pause = idle) {
  const step = Math.round(fps / 2)
  let until = duration
  for (const cut of cuts) if (cut > from) until = Math.min(until, cut)
  for (let i = Math.floor(from * fps / step) * step; i < until * fps; i += step) {
    if (checked.has(i)) continue
    await pause()
    if (!current()) return null
    if (cuts.size >= MAX_CUTS) throw Error('Too many cuts in this video.')
    const last = Math.min(i + step, Math.ceil(duration * fps) - 1)
    const frame = last > i ? await pictureCut(i, last, read) : null
    if (!current()) return null
    checked.add(i)
    if (frame !== null) {
      cuts.add(frame / fps)
      if (frame / fps > from) break
    }
  }
  return Float64Array.of(-1 - from, ...Float64Array.from(cuts).sort())
}

/** Fill the visible tiles first, then look for cuts in half-second intervals of the visible video. */
export function videoStrip(surface, sendCuts, report) {
  let canvas, source, reader, view, busy = false
  const cuts = new Set(), checked = new Set()
  const current = (job) => job === view && !!reader

  async function paint(job) {
    const { ready, video, fps, cache, read } = reader
    if (!(await ready)) throw Error('Could not read the video pictures.')
    if (!current(job) || !Number.isFinite(video.duration)) return
    const duration = Math.min(video.duration, 86400)
    const { edges, startX } = job
    // The end counts as a cut, so that clips snap to it and the whole film can come into view.
    if (!cuts.size && duration > 0) {
      cuts.add(duration)
      sendCuts(Float64Array.of(duration))
    }
    if (job.seek >= 0) {
      const result = await nextPictureCut(reader, duration, job.seek, cuts, checked, () => current(job))
      if (result && current(job)) sendCuts(result)
      return
    }
    const tiles = pictureTiles(edges, startX, duration, fps)
    const ctx = canvas.getContext('2d')
    for (const tile of tiles) {
      if (!cache.get(tile.frame)) {
        await idle()
        if (!current(job)) return
        await read(tile.frame)
        if (!current(job)) return
      }
      ctx.putImageData(cache.get(tile.frame), tile.x, 1, 0, 0, tile.width, HEIGHT)
    }
    const step = Math.round(fps / 2)
    const end = Math.min(duration, edges.at(-1)) * fps
    for (let i = Math.max(0, Math.floor(edges[0] * fps / step) * step); i < end; i += step) {
      if (checked.has(i)) continue
      await idle()
      if (!current(job) || cuts.size >= MAX_CUTS) return
      const last = Math.min(i + step, Math.ceil(duration * fps) - 1)
      const cut = last > i ? await pictureCut(i, last, read) : null
      if (!current(job)) return
      checked.add(i)
      if (cut !== null) {
        cuts.add(cut / fps)
        sendCuts(Float64Array.from(cuts).sort())
      }
    }
  }

  async function run() {
    if (busy) return
    busy = true
    const job = view
    try {
      await paint(job)
    } catch (error) {
      if (current(job)) report(error.message)
    } finally {
      busy = false
      if (view && job !== view) run()
    }
  }

  return (file, words) => {
    const [x, y, width, height, fps, , startX, seek] = words
    if (source !== file || (fps && reader && reader.fps !== fps)) {
      reader?.close()
      reader = view = null
      source = file
      cuts.clear()
      checked.clear()
      if (file) sendCuts(new Float64Array())
    }
    if (!file || !width) {
      if (canvas) canvas.hidden = true
      view = null
      return
    }
    if (!canvas) {
      canvas = document.createElement('canvas')
      canvas.dataset.ownSize = ''
      canvas.setAttribute('aria-hidden', 'true')
      surface.querySelector('#access').before(canvas)
    }
    const edges = words.subarray(8)
    if (view && seek === view.seek && x === view.x && width === view.width && startX === view.startX &&
        edges.length === view.edges.length && edges.every((t, i) => t === view.edges[i])) return
    canvas.hidden = false
    canvas.width = Math.ceil(width)
    canvas.height = height
    Object.assign(canvas.style, { left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px' })
    reader ??= decoder(file, fps)
    view = { x, width, startX, edges, seek }
    run()
  }
}
