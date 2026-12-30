// Only the picture follows the transport. All positions are seconds except for the two performance clock readings.

// Up to 40 ms is ordinary drift. Beyond that, a 20% correction can recover
// another 80 ms in 400 ms without interrupting the decoder.
// A seek can finish before the media clock starts. Give it time to run before seeking again.
const SEEK_ERROR = 0.12
const REPORT_SECONDS = 1 / 30

/** Decide what to do on this report. A seek in flight finishes before we act on the newest target. */
export function videoStep({ position, playing, at }, now, offset, video, lastSeek = {}) {
  const { held, seekLead = 0, ended = -Infinity } = lastSeek
  const { currentTime, duration, paused, seeking } = video
  const time = position - offset + (playing ? (now - at) / 1000 : 0)
  const play = playing && time >= 0 && time < duration
  const target = Math.max(0, Math.min(duration, time))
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
        if (!blocked) onProblem(`The browser blocked “${name}” from playing. Stop the song and play it again.`)
        blocked = true
      })
    }
  }

  function failed() {
    const message = `Cannot play “${name}”. Try a video format this browser supports.`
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

    /** Stamp the engine report with at = performance.now() when it reaches the page. */
    follow({ position, playing, at }) {
      report = { position, playing, at }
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
    throw Error(`“${file.name}” has no audio this browser can decode.`, { cause: error })
  }
}
