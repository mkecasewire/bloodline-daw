// Recording from a microphone or line input. Uses the app's AudioContext, whose clock numbers every recorded frame.
import { desktop, openMicrophone, wording } from './desktop.js'
import { whyPaused } from './no-sound.js'
import { outputDelay } from './output-time.js'
import { breathe } from './wasm.js'

// Frames per block of a recording in progress: 2 MB a channel, about 11 seconds.
const BLOCK = 1 << 19
// Blocks copied between pauses when a recording is put together.
const BLOCKS_PER_SLICE = 4
// How much of a recording is handed over at a time for safe keeping.
const PIECE_SECONDS = 0.5
// Rounds of a loop: the most a clip can have, and the shortest last one that counts.
const MAX_TAKES = 999
const LEAST_TAKE_SECONDS = 0.25
// What is kept after the second mark, so that the end of the take can be moved.
const AFTER_MARK_SECONDS = 1
// The page goes on without the end of a recording once this many checks in a row, this far apart, saw nothing arrive.
// One long wait would not do: after a freeze its timer can run before the sound that is waiting for the page.
const QUIET_CHECKS = 4
const QUIET_MS = 250

// A dropout is at least this many exactly silent frames directly after sound of at least this level. Real inputs
// always carry some noise, and a noise gate fades out first.
const DROPOUT_FRAMES = 64
const DROPOUT_LEVEL = 0.003
// An input that hands over nothing at all for this long may be gone for good.
const GONE_SECONDS = 2
// How much of the level of a frame still counts one frame later: next to nothing after 2 ms.
const LEVEL_DECAY = 0.95
// An input that was just opened may take this long until its first sound.
const OPENING_SECONDS = 0.1
// Audio time that falls behind the clock by more than this within one window means lost sound.
const SLIP_MS = 20
const SLIPS_PER_SECOND = 2
// Firefox on Linux keeps the sound that came from the input while the computer was too busy and hands all later sound over
// that much later, until the input is opened again. This much of a stall is worth it.
const KEEPS_LAG = /Linux.*Firefox\//
const STALL_MS = 10
// Opened sooner than this after it was closed, it is still the old one with its lag.
const CLOSING_MS = 500
// Opening it can stall the sound as well, even for two seconds, but leaves no lag. Stalls count after this much sound.
const SETTLING_SECONDS = 1

// The latency test: sweeps at uneven distances, so that no echo, rhythm or late sweep fits all of them.
const SWEEP_SECONDS = 0.15
const SWEEP_HZ = [500, 5000]
const SWEEP_LEVEL = 0.05
const SWEEP_STARTS = [0, 0.8, 1.75]
const MAX_DELAY_SECONDS = 0.6
// How far the match must stand out from the rest, and how closely the sweeps must agree.
const MATCH_RATIO = 8
const AGREE_SECONDS = 0.001

// The most channels Web Audio works with. Browsers give what they have if it is less.
const MAX_CHANNELS = 32
/** The number of the first channel of the song. Those of the device come before it. */
export const SONG = MAX_CHANNELS
// As in recorder-worklet.js, and how many seconds of sound can be on their way before the audio thread has to allocate.
const CHUNK = 1024
const SPARE_SECONDS = 2

const NOT_SECURE = 'Recording needs a secure address: use https or localhost.'
const NO_INPUT = 'Bloodline cannot record from a microphone here. Record in another app, then choose Import audio.'
const NOT_LOADED = wording('The recorder could not be loaded. Check your internet connection, then try again.', 'The recorder could not be loaded. Restart Bloodline and try again.')
const MUTED = 'The system muted the input. Until it comes back, you are recording silence.'
const NOT_HEARD =
  'The test sound was not heard clearly, so the delay is still unknown. Turn the speakers up, or connect the output ' +
  'to the input with a cable, and try again when it is quiet.'

/** What went wrong when an input was opened, in plain words. */
export function explain(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return /system/i.test(error.message)
        ? "Your system does not let Bloodline use the microphone. Allow it in its privacy settings, then try again."
        : wording("Bloodline may not use the microphone. Allow it in the browser's settings for this site, then try again.", 'Allow microphone access for Bloodline in your privacy settings, then try again.')
    case 'NotFoundError':
      return 'No microphone or line input was found. Connect one, then try again.'
    case 'NotSupportedError':
      return NO_INPUT
    case 'OverconstrainedError':
      return 'That input is no longer there. Connect it again or choose another one.'
    case 'NotReadableError':
    case 'AbortError':
      return 'The input could not be started. Another program may be using it: close that program, then try again.'
    default:
      return `The input could not be opened: ${error?.message ?? error}`
  }
}

function seconds(value) {
  if (value < 0.1) return `${Math.max(1, Math.round(value * 1000))} milliseconds`
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} seconds`
}

/** One sentence about the sound that is missing in a recording, `{ at, frames }` each, with the places if they are few. */
export function gapsText(gaps, rate) {
  const total = seconds(gaps.reduce((sum, { frames }) => sum + frames, 0) / rate)
  const places = [...new Set(gaps.map(({ at }) => (at < rate / 10 ? 'at the start' : `after ${seconds(at / rate)}`)))]
  const where = gaps.length > 3 ? '' : ` (${places.join(', ').replace(/, ([^,]*)$/, ' and $1')})`
  const what = gaps.length === 1 ? `a gap of about ${total}` : `${gaps.length} gaps, about ${total} in all`
  return `This recording has ${what}${where}; try Freeze on tracks with heavy effects before you record again.`
}

/**
 * How much audio time fell behind the clock: other browsers skip input without a trace when the computer is too slow.
 * Messages can arrive late but never early, so the smallest lag in each window is the true one.
 */
class Slip {
  constructor(rate) {
    this.rate = rate
    this.window = { until: 0, lag: Infinity }
    this.lag = Infinity
  }

  /** Hears that the frames before `next` were finished at `clock` milliseconds. Returns how many milliseconds were lost since the window before. */
  hear(next, clock) {
    const { window } = this
    window.lag = Math.min(window.lag, clock - (next / this.rate) * 1000)
    if (next < window.until) return 0
    const late = window.lag - this.lag
    this.lag = window.lag
    this.window = { until: next + this.rate / SLIPS_PER_SECOND, lag: Infinity }
    return late
  }
}

/** One recording: puts chunks in place by their frame numbers and notices lost sound. */
export class Take {
  /** `song` says of each channel whether it is of the song, which can be silent at any time. */
  constructor(from, channels, rate, song = []) {
    this.song = song
    // Of the song alone nothing gets lost: what the engine makes is what is heard.
    this.device = !song.length || song.includes(false)
    this.rate = rate
    this.from = from
    this.next = from
    this.begun = false
    // A list of blocks for each channel, or its finished array once `join` has made it. Skipped blocks are silent.
    this.channels = Array.from({ length: channels }, () => [])
    this.level = 0
    this.silent = 0
    this.warned = false
    this.behind = new Slip(rate)
    // Whether it was said that nothing comes from the device any more.
    this.dry = false
  }

  /** The audio thread has begun, at this frame. Until then, nothing is missing. */
  begin(from) {
    this.begun = true
    this.from = from
    // The frame after the last one so far.
    this.next = from
  }

  /**
   * Adds a chunk that starts at frame `at` and was finished at `clock` milliseconds. Returns what was lost before or in
   * it as `{ at, frames, silent }`, counted from the start of the recording. `silent` means that the input went exactly
   * silent, which can be intended when it is not a microphone; `frames` is Infinity while that goes on.
   */
  add(at, parts, clock) {
    this.begun = true
    this.dry = false
    const lost = this.skip(at)
    let done = 0
    while (done < parts[0].length) {
      const to = this.next - this.from
      const index = Math.floor(to / BLOCK)
      const count = Math.min(parts[0].length - done, BLOCK - (to % BLOCK))
      parts.forEach((part, i) => {
        const block = (this.channels[i][index] ??= new Float32Array(BLOCK))
        block.set(part.subarray(done, done + count), to % BLOCK)
      })
      done += count
      this.next += count
    }
    if (!this.device) return lost
    const heard = this.song.length ? parts.filter((_, i) => !this.song[i]) : parts
    return [...lost, ...this.dropouts(at - this.from, heard), ...this.slip(clock)]
  }

  /** Ends the recording exactly at `frame`, with silence for whatever is missing there. */
  end(frame) {
    const lost = this.begun ? this.skip(frame) : []
    this.next = Math.max(this.from, Math.min(this.next, frame))
    return lost
  }

  /** A copy of the sound between two frames, which must have arrived. */
  copy(from, to) {
    return this.channels.map((blocks) => {
      const part = new Float32Array(to - from)
      for (let at = from - this.from; at < to - this.from; at = (Math.floor(at / BLOCK) + 1) * BLOCK) {
        const block = blocks[Math.floor(at / BLOCK)]
        if (block) part.set(block.subarray(at % BLOCK, Math.min(BLOCK, (at % BLOCK) + to - this.from - at)), at - (from - this.from))
      }
      return part
    })
  }

  /** Leaves silence up to `frame` if that has not been reached. */
  skip(frame) {
    if (frame <= this.next) return []
    const lost = { at: this.next - this.from, frames: frame - this.next }
    this.next = frame
    return [lost]
  }

  /** Sound that was cut to exact silence: what some browsers deliver when their input runs dry. */
  dropouts(at, parts) {
    const lost = []
    for (let i = 0; i < parts[0].length; i++) {
      let level = 0
      for (const part of parts) level = Math.max(level, Math.abs(part[i]))
      if (level > 0) {
        if (this.silent >= DROPOUT_FRAMES && this.level >= DROPOUT_LEVEL && !this.warned) {
          lost.push({ at: at + i - this.silent, frames: this.silent, silent: true })
        }
        this.level = Math.max(level, this.level * LEVEL_DECAY)
        this.silent = 0
        this.warned = false
      } else if (++this.silent === this.rate && this.level >= DROPOUT_LEVEL) {
        lost.push({ at: at + i + 1 - this.silent, frames: Infinity, silent: true })
        this.warned = true
      }
    }
    return lost
  }

  slip(clock) {
    const late = this.behind.hear(this.next, clock)
    return late > SLIP_MS ? [{ at: this.next - this.from, frames: Math.round((late / 1000) * this.rate) }] : []
  }

  /** The audio thread has reached `frame`. Returns what is lost if nothing at all came from the device for a while, once. */
  reach(frame) {
    if (!this.begun || !this.device || this.dry || frame - this.next < GONE_SECONDS * this.rate) return []
    this.dry = true
    return [{ at: this.next - this.from, frames: Infinity, silent: true }]
  }

  /** One array per channel. Every block is let go once copied; if memory runs out, call it again to carry on. */
  async join() {
    const frames = this.next - this.from
    for (const [i, blocks] of this.channels.entries()) {
      if (!Array.isArray(blocks)) continue
      let whole
      try {
        whole = new Float32Array(frames)
      } catch {
        throw Error(
          'There is not enough memory to finish the recording. It is not lost: close other programs, then stop it again.',
        )
      }
      for (let index = 0; index * BLOCK < frames; index++) {
        const at = index * BLOCK
        if (blocks[index]) {
          whole.set(blocks[index].subarray(0, frames - at), at)
          // Frees the memory now; left to the browser, a long recording would for a while be there twice.
          blocks[index].buffer.transfer?.(0)
          blocks[index] = undefined
        }
        if (index % BLOCKS_PER_SLICE === BLOCKS_PER_SLICE - 1) await breathe()
      }
      this.channels[i] = whole
    }
    return this.channels
  }
}

function sweep(rate) {
  const data = new Float32Array(Math.round(SWEEP_SECONDS * rate))
  const [low, high] = SWEEP_HZ
  for (let i = 0; i < data.length; i++) {
    const t = i / rate
    const phase = 2 * Math.PI * (low * t + ((high - low) * t * t) / (2 * SWEEP_SECONDS))
    data[i] = Math.sin(phase) * Math.sin((Math.PI * i) / data.length)
  }
  return data
}

/** The quiet sound the latency test plays. */
export function testSound(rate) {
  const part = sweep(rate).map((value) => value * SWEEP_LEVEL)
  const sound = new Float32Array(Math.round(SWEEP_STARTS.at(-1) * rate) + part.length)
  for (const start of SWEEP_STARTS) sound.set(part, Math.round(start * rate))
  return sound
}

/** In place, for a power of two. */
export function fourier(re, im) {
  const size = re.length
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let half = 1; half < size; half *= 2) {
    for (let k = 0; k < half; k++) {
      const cos = Math.cos((Math.PI * k) / half)
      const sin = -Math.sin((Math.PI * k) / half)
      for (let a = k; a < size; a += 2 * half) {
        const b = a + half
        const x = re[b] * cos - im[b] * sin
        const y = re[b] * sin + im[b] * cos
        re[b] = re[a] - x
        im[b] = im[a] - y
        re[a] += x
        im[a] += y
      }
    }
  }
}

/** Where `part` fits best in `data`, and how far that stands out from everywhere else. */
function match(data, part) {
  const size = 2 ** Math.ceil(Math.log2(data.length))
  const spectrum = (values) => {
    const re = new Float64Array(size)
    const im = new Float64Array(size)
    re.set(values)
    fourier(re, im)
    return [re, im]
  }
  const [a, b] = spectrum(data)
  const [c, d] = spectrum(part)
  // The product with the conjugate, conjugated again so that a forward transform inverts it.
  const re = a.map((_, i) => a[i] * c[i] + b[i] * d[i])
  const im = a.map((_, i) => a[i] * d[i] - b[i] * c[i])
  fourier(re, im)
  let at = 0
  let power = 0
  const places = data.length - part.length + 1
  for (let i = 0; i < places; i++) {
    power += re[i] ** 2
    if (Math.abs(re[i]) > Math.abs(re[at])) at = i
  }
  return { at, ratio: power ? Math.abs(re[at]) / Math.sqrt(power / places) : 0 }
}

/**
 * How many frames after it was played the test sound appears in a recording whose first frame is the sound's first, or
 * null unless every sweep is found clearly and at the same distance.
 */
export function findDelay(channels, rate) {
  const part = sweep(rate)
  const length = part.length + Math.round(MAX_DELAY_SECONDS * rate)
  let best = null
  for (const data of channels) {
    const found = SWEEP_STARTS.map((start) => {
      const from = Math.round(start * rate)
      return match(data.subarray(from, from + length), part)
    })
    const places = found.map(({ at }) => at).sort((a, b) => a - b)
    const ratio = Math.min(...found.map((one) => one.ratio))
    if (ratio < MATCH_RATIO || places.at(-1) - places[0] > AGREE_SECONDS * rate) continue
    if (!best || ratio > best.ratio) best = { ratio, delay: places[1] }
  }
  return best && best.delay
}

/**
 * With a driver, the recorder runs on the worker's clock and reads its input channels directly. Otherwise it runs
 * on the browser's AudioContext. `onLevel(peaks)` hears the peak of each
 * channel about 30 times a second while an input is open. `onProblem(text, ended, passing)` tells the user about problems;
 * when `ended` is true, the recording is over and `stop()` returns what there is. A `passing` one need not stay. Methods that fail throw an Error to show.
 * `onSolved(text)` hears that a problem is over, and `onLost(cut)` that the input went away by itself, and whether that cut a recording off.
 * `beforeRecord()` runs before every capture, including hardware returns and input checks.
 * `listen(node)` connects the sound of an input that was opened to where `monitor` plays it. The recording never has
 * anything done to it on the way there. `listenToSong(node)` connects the sound of the song to the second input of a node.
 * With `song`, `onLevel` gets the peaks of the song's channels second.
 */
export function createRecorder({ context: browser, driver = null, onLevel, onProblem, onSolved = () => {}, onLost = () => {}, beforeRecord = () => {},
  listenToSong = () => {}, listen = (node) => node.connect(browser.destination) }) {
  const context = driver?.clock ?? browser
  const channelNames = driver ? driver.info.inputs.slice(0, MAX_CHANNELS).map((name, i) => name || `Input ${i + 1}`) : []
  const deviceName = driver?.info.name || 'Sound driver'
  const rate = context.sampleRate
  let worklet = null
  // Identifies the last call of `open` or `close`; an older one that is still waiting for the user gives up.
  let request = null
  let input = null
  let take = null
  let takes = 0
  let measuring = false
  let monitoring = false
  // How many channels of the song there are.
  let songs = 0
  // After a failure, wait for a new recording or a change of sources before trying the song alone again.
  let retrySong = false

  context.addEventListener?.('statechange', () => {
    if (context.state !== 'running') interrupt('Recording stopped because the system paused the sound.')
  })
  // Keeps the screen on while something is recorded, because a phone that locks itself stops the sound.
  let awake = null
  async function stayAwake(on) {
    const before = awake
    const mine = (awake = on ? navigator.wakeLock?.request('screen').catch(() => null) : null)
    await (await before)?.release()
    return mine
  }
  document.addEventListener('visibilitychange', () => {
    // The browser lets go of it whenever the page is hidden.
    if (!document.hidden && recording()) stayAwake(true)
    if (desktop || !document.hidden || !recording() || measuring) return
    onProblem('Recording goes on in the background, but some browsers pause it there. Keep this page in view.', false, true)
  })

  function frameOf(time) {
    if (!Number.isFinite(time)) throw TypeError(`Not a time: ${time}`)
    return Math.round(time * rate)
  }

  const recording = () => !!take && !take.over

  function loadWorklet() {
    if (driver) return
    worklet ??= context.audioWorklet.addModule(new URL('./recorder-worklet.js', import.meta.url)).catch((error) => {
      worklet = null
      throw Error(NOT_LOADED, { cause: error })
    })
    return worklet
  }

  async function open(deviceId) {
    if (take) throw Error('Stop recording before you change the input.')
    close()
    if (driver) {
      if (driver.info.listening === false) throw Error('Allow inputs in the companion window, then reopen the sound driver.')
      const channels = channelNames.length
      if (!channels) throw Error('Choose inputs for the sound driver in Preferences.')
      const node = createNode(channels)
      input = attach({ node, nodes: [node], channels })
      return { label: deviceName, channels }
    }
    const mine = (request = {})
    if (typeof navigator.mediaDevices?.getUserMedia !== 'function' || !context.audioWorklet) {
      throw Error(globalThis.isSecureContext ? NO_INPUT : NOT_SECURE)
    }
    await loadWorklet()
    let stream
    try {
      stream = await ask(deviceId)
      if (request === mine) input = connect(stream, deviceId)
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop())
      throw Error(explain(error), { cause: error })
    }
    if (request !== mine) {
      stream.getTracks().forEach((track) => track.stop())
      throw Error('Another input was chosen, or the input was closed.')
    }
    const { label } = input.track
    const { echoCancellation, noiseSuppression, autoGainControl } = input.track.getSettings()
    if (echoCancellation || noiseSuppression || autoGainControl) {
      onProblem('Processing still changes the sound of this input, so recordings may sound thin or uneven.', false, true)
    }
    return { label, channels: input.channels }
  }

  const ask = (deviceId) => openMicrophone(navigator.mediaDevices, {
    audio: {
      ...(deviceId && { deviceId: { exact: deviceId } }),
      channelCount: { ideal: MAX_CHANNELS },
      sampleRate: { ideal: rate },
      // The shortest delay the browser offers.
      latency: { ideal: 0 },
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      voiceIsolation: false,
    },
  })

  /** The node that records: the device at its first input, the song at its second. */
  function createNode(channels) {
    const options = {
      numberOfInputs: 2,
      channelCount: MAX_CHANNELS,
      // Each input as many channels as it has: nothing is mixed.
      channelCountMode: 'max',
      channelInterpretation: 'discrete',
      outputChannelCount: [1],
      processorOptions: { channels },
    }
    if (driver) return driver.node('bloodline-recorder', options)
    const node = new AudioWorkletNode(context, 'bloodline-recorder', options)
    node.connect(context.destination)
    return node
  }

  function attach(opened) {
    const { node } = opened
    node.port.onmessage = ({ data }) => receive(opened, data)
    node.onprocessorerror = () => lose(opened, 'Recording stopped because of an unexpected error.')
    listenToSong(songs ? node : null)
    if (songs) node.port.postMessage({ type: 'song', channels: songs })
    retrySong = false
    return opened
  }

  /** Without a device, a node for the song alone. */
  async function openSong() {
    await loadWorklet()
    connectSong()
  }

  function connectSong() {
    if (input || !songs || context.state === 'closed') return
    const node = createNode(0)
    input = attach({ track: null, node, monitor: null, nodes: [node], channels: 0 })
  }

  function connect(stream, deviceId) {
    const [track] = stream.getAudioTracks()
    const channels = Math.min(MAX_CHANNELS, track.getSettings().channelCount ?? 2)
    // Every channel as it is: nothing is mixed.
    const as = { channelCount: channels, channelCountMode: 'explicit', channelInterpretation: 'discrete' }
    const source = context.createMediaStreamSource(stream)
    const node = createNode(channels)
    const monitor = new GainNode(context, { gain: monitoring ? 1 : 0, ...as })
    listen(monitor)
    const opened = attach({ deviceId, node, monitor, nodes: [node, monitor], channels, keepsLag: KEEPS_LAG.test(navigator.userAgent), stalled: false })
    plug(opened, track, source)
    return opened
  }

  /** Has the sound of a device go to the nodes of an input. */
  function plug(opened, track, source) {
    source.connect(opened.node)
    source.connect(opened.monitor)
    Object.assign(opened, { track, source, slip: null })
    track.onended = () =>
      lose(opened, 'The input stopped: it was unplugged, or permission to use it was withdrawn.')
    track.onmute = () => {
      if (recording()) onProblem(MUTED, false)
    }
    track.onunmute = () => onSolved(MUTED)
  }

  function unplug({ track, source }) {
    if (track) track.onended = track.onmute = track.onunmute = null
    track?.stop()
    source?.disconnect()
  }

  /** Opens the device of an input again after a stall, which ends the lag that the browser would keep. See `KEEPS_LAG`. */
  async function freshen(opened) {
    opened.stalled = false
    opened.reopening = true
    unplug(opened)
    let stream
    try {
      await new Promise((resolve) => setTimeout(resolve, CLOSING_MS))
      if (opened !== input) return
      stream = await ask(opened.deviceId)
      if (opened === input) {
        plug(opened, stream.getAudioTracks()[0], context.createMediaStreamSource(stream))
        opened.reopening = false
        return
      }
    } catch (error) {
      lose(opened, explain(error))
    }
    stream?.getTracks().forEach((track) => track.stop())
  }

  /** The input is gone for good. */
  function lose(from, text) {
    if (from !== input) return
    const cut = recording() && !measuring
    if (cut) interrupt(text)
    else onProblem(text, false)
    // A node for the song alone that fails would be made and fail again without end.
    retrySong = !from.channels
    close()
    onLost(cut)
  }

  function close() {
    request = null
    if (!input) return
    const { node, nodes, channels } = input
    unplug(input)
    input = null
    if (recording()) cut()
    node.port.postMessage({ type: 'close' })
    for (const part of nodes) part.disconnect()
    if (channels) onLevel(new Float32Array(0))
    if (songs && !retrySong) openSong().catch((error) => onProblem(error.message, false))
  }

  /** The time a message was sent, on a clock that nobody sets. A frozen page may receive it much later. */
  const sentAt = ({ clock }) => performance.now() - (Date.now() - clock)

  /** Whether the sound stalled since the last window, once an input that was opened has settled. */
  function stalls(opened, message) {
    if (!opened.slip) {
      opened.slip = new Slip(rate)
      opened.settled = message.at + SETTLING_SECONDS * rate
    }
    return message.at >= opened.settled && opened.slip.hear(message.at, sentAt(message)) > STALL_MS
  }

  function receive(from, message) {
    if (message.type === 'level') {
      if (from !== input) return
      onLevel(message.peaks, message.song)
      if (take && !take.over) for (const lost of take.audio.reach(Math.min(message.at, take.to))) reportLoss(lost)
      if (from.keepsLag && !from.reopening && stalls(from, message)) from.stalled = true
      if (from.stalled && !take) freshen(from)
      return
    }
    if (message.id !== take?.id || take.over) return
    take.quiet = 0
    if (message.type === 'begin') {
      take.audio.begin(message.at)
      take.opening = message.opening
      take.kept = message.at
      take.onBegin?.(message.at)
    } else if (message.type === 'gap') {
      const at = message.at - take.audio.from
      const last = take.gaps.at(-1)
      if (last && last.at + last.frames === at) {
        last.frames += message.frames
        take.longest = Math.max(take.longest, last.frames)
      } else reportLoss({ at, frames: message.frames })
    } else if (message.type === 'audio') {
      // It is back, and how much is missing is said below.
      if (take.audio.dry) onSolved(take.gone)
      for (const lost of take.audio.add(message.at, message.parts, sentAt(message))) reportLoss(lost)
      if (driver && !driver.info.gaps && driver.info.late > take.late) {
        // An older companion reports a count, without saying where. A newer one leaves out the lost frames, and `add` finds them. Mark the affected length at the latest recorded block.
        const recorded = take.audio.next - take.audio.from
        const frames = Math.min(recorded, (driver.info.late - take.late) * driver.info.buffer)
        take.late = driver.info.late
        if (frames > 0) reportLoss({ at: recorded - frames, frames })
      }
      from.node.port.postMessage({ type: 'spare', spare: message.parts.map((part) => new Float32Array(part.buffer)) }, message.parts.map((part) => part.buffer))
      const { next } = take.audio
      if (take.onPiece && next - take.kept >= PIECE_SECONDS * rate) {
        const marks = take.gaps.slice(take.keptGaps ?? 0).map(({ at, frames }) => ({ at: at + take.audio.from, frames }))
        take.keptGaps = take.gaps.length
        take.onPiece(take.kept, take.audio.copy(take.kept, next), ...marks)
        take.kept = next
      }
    } else {
      // It ended by itself, after the last frame that arrived.
      if (message.quiet) take.to = Math.min(take.to, take.audio.next)
      const mine = take
      finish(mine, true)
      if (message.quiet && !mine.stopped && !mine.interrupted) mine.onEnd?.()
    }
  }

  function reportLoss({ at, frames, silent }) {
    if (measuring) return
    // Firefox needs a moment until a new input delivers. Nobody has begun by then.
    if (take.opening && at === 0 && frames <= rate * OPENING_SECONDS) return
    const place = at < rate / 10 ? 'at the start of the recording' : `${seconds(at / rate)} into the recording`
    if (frames === Infinity) {
      const text = `The input fell completely silent ${place}. Check that it is still connected.`
      if (take.audio.dry) take.gone = text
      onProblem(text, false)
      return
    }
    if (silent && take.gaps.some((g) => g.at <= at && g.at + g.frames >= at + frames)) return
    take.gaps.push({ at, frames })
    // The first and any longer one at once, the total when the recording is stopped.
    if (frames <= take.longest) return
    take.longest = frames
    const length = `about ${seconds(frames / rate)}`
    // See `KEEPS_LAG`.
    const rest = input?.keepsLag ? 'What follows can be up to 0.2 seconds late.' : 'What follows is in time.'
    const text = silent
      ? `The input went completely silent for ${length}, ${place}. If that was not you, the computer was too busy.`
      : `The computer was too busy and lost ${length} of sound ${place}. ${rest}`
    take.losses.push(text)
    onProblem(text, false)
  }

  function begin(from, onPiece, use = Array.from({ length: input.channels }, (_, i) => i), { sound = false, wait = null, onBegin = null, onEnd = null } = {}) {
    beforeRecord()
    take = {
      onPiece,
      onBegin,
      onEnd,
      waits: !!wait,
      kept: from,
      id: ++takes,
      audio: new Take(from, use.length, rate, use.some((channel) => channel >= SONG) ? use.map((channel) => channel >= SONG) : []),
      port: input.node.port,
      to: Infinity,
      interrupted: false,
      over: false,
      gaps: [],
      // What was said about them while it ran.
      losses: [],
      late: driver?.info.late ?? 0,
      longest: 0,
      opening: false,
      quiet: 0,
      timer: 0,
      result: null,
    }
    stayAwake(true)
    const mine = take
    mine.ended = new Promise((resolve) => (mine.resolve = resolve))
    // Handed over, so that the audio thread need not make them.
    const spare = Array.from({ length: use.length * Math.ceil((SPARE_SECONDS * rate) / CHUNK) }, () => new Float32Array(CHUNK))
    mine.port.postMessage({ type: 'start', id: mine.id, at: from, use, sound, wait, spare }, spare.map((part) => part.buffer))
  }

  /** Ends the recording at a frame, or sooner if that was asked before. */
  function end(frame) {
    const mine = take
    mine.to = Math.min(mine.to, frame)
    expectEnd(mine)
    // At frame 0, it hands over what it has without waiting for more.
    mine.port.postMessage({ type: 'stop', id: mine.id, at: mine.interrupted ? 0 : mine.to })
  }

  /** Goes on without the audio thread if it does not answer, for example because the sound is paused. */
  function expectEnd(mine) {
    clearTimeout(mine.timer)
    const wait = Math.max(0, mine.to / rate - context.currentTime) * 1000
    mine.timer = setTimeout(() => {
      // Audio time can stand still for seconds, for example while Firefox opens an input.
      if (frameOf(context.currentTime) >= mine.to) mine.quiet++
      if (mine.quiet < QUIET_CHECKS) expectEnd(mine)
      else finish(mine, false)
    }, wait + QUIET_MS)
  }

  /** Ends the recording with what the audio thread has now. */
  function cut() {
    take.interrupted = true
    end(frameOf(context.currentTime))
  }

  function interrupt(text) {
    // Nothing is lost if it was just about to end anyway.
    if (!recording() || take.interrupted || take.to <= frameOf(context.currentTime)) return
    cut()
    if (!measuring) onProblem(`${text} What was recorded until then is kept.`, true)
  }

  function finish(mine, answered) {
    if (mine.over) return
    mine.over = true
    stayAwake(false)
    clearTimeout(mine.timer)
    // Only an ordinary end is filled up to the time asked for.
    const whole = answered && !mine.interrupted
    const missing = mine.to - mine.audio.next
    if (!answered && !mine.interrupted && !measuring && missing > 0) {
      const part = mine.audio.begun ? `The last ${seconds(missing / rate)} of the recording` : 'The recording'
      onProblem(`${part} did not arrive.`, false)
    }
    for (const lost of mine.audio.end(whole ? mine.to : Math.min(mine.to, mine.audio.next))) reportLoss(lost)
    mine.resolve()
  }

  async function collect(mine, fit) {
    await mine.ended
    // Silence beyond the end, or less than there is.
    if (fit) mine.audio.next = Math.max(mine.audio.from, fit(mine.audio.next))
    try {
      const channels = await mine.audio.join()
      if (mine.gaps.length > 1) {
        // One sentence takes the place of those.
        for (const text of mine.losses) onSolved(text)
        onProblem(gapsText(mine.gaps, rate), false)
      }
      // One that waited for sound can have been followed by the next.
      if (take === mine) take = null
      return { rate, channels, startTime: mine.audio.from / rate, gaps: mine.gaps }
    } catch (error) {
      mine.result = null
      throw error
    }
  }

  function stop(mine, at, fit) {
    mine.stopped = true
    if (mine === take && recording() && !mine.interrupted) end(frameOf(at))
    mine.result ??= collect(mine, fit)
    return mine.result
  }

  function requireReady() {
    if (!input) throw Error('Choose an input before you record.')
    if (measuring) throw Error('Wait until the delay is measured.')
    if (take && !(take.waits && take.over)) throw Error('Stop the last recording first.')
    if (context.state !== 'running') throw Error(whyPaused(context) || 'Sound is paused. Click inside the window, then try again.')
  }

  function setMonitor(on) {
    input?.monitor?.gain.setTargetAtTime(on ? 1 : 0, context.currentTime, 0.01)
  }

  // With an input selection, keep ten seconds for a microphone check. Neither test goes to rescue storage.
  async function playTest(use, signal) {
    const sound = testSound(rate)
    const buffer = new AudioBuffer({ length: sound.length, sampleRate: rate })
    buffer.copyToChannel(sound, 0)
    const from = frameOf(context.currentTime + 0.2)
    const source = new AudioBufferSourceNode(context, { buffer })
    source.connect(context.destination)
    source.start(from / rate)
    begin(from, null, use)
    const mine = take
    end(from + (use ? 10 * rate : sound.length + Math.ceil(MAX_DELAY_SECONDS * rate)))
    const cancel = () => {
      source.stop()
      if (!mine.over) cut()
    }
    signal?.addEventListener('abort', cancel)
    try {
      const { channels } = await collect(mine)
      if (mine.interrupted || mine.audio.from !== from) return null
      return channels
    } finally {
      signal?.removeEventListener('abort', cancel)
      source.disconnect()
    }
  }

  async function measure(use, signal) {
    requireReady()
    if (driver && !use) throw Error('The sound driver reports the delay. No measurement is needed.')
    if (driver) throw Error('Check the input with the recording panel meters while using a sound driver.')
    if (!input.track) throw Error('Choose an input first.')
    if (use?.some(channel => channel >= input.channels)) throw Error('Choose an input that is available.')
    const settings = input.track.getSettings()
    measuring = true
    setMonitor(false)
    try {
      const channels = await playTest(use, signal)
      if (use) {
        if (!channels) throw Error('The microphone check stopped. Check the input and try again.')
        return { channels, settings, rate }
      }
      const frames = channels && findDelay(channels, rate)
      if (frames === null) throw Error(NOT_HEARD)
      return frames / rate
    } finally {
      measuring = false
      setMonitor(monitoring)
    }
  }

  return {
    driver,
    channelNames,
    /** The devices as `{ id, label }`. The driver exposes its channels separately, all on one device. */
    async inputs() {
      if (driver) return [{ id: 'driver', label: deviceName }]
      if (!navigator.mediaDevices) throw Error(globalThis.isSecureContext ? NO_INPUT : NOT_SECURE)
      if (typeof navigator.mediaDevices.enumerateDevices !== 'function') return []
      const devices = await navigator.mediaDevices.enumerateDevices()
      return devices
        .filter(({ kind }) => kind === 'audioinput')
        .map(({ deviceId, label }, i) => ({ id: deviceId, label: label || `Input ${i + 1}` }))
    },

    /**
     * Opens an input by id, or the system's default for an empty one, asking for permission if needed. Resolves to
     * `{ label, channels }` with as many channels as the browser offers.
     */
    open: (deviceId = '') => open(deviceId),

    /** Whether an input is open. */
    opened: () => !!input?.channels,
    // Let Talk exclude this device, including the system default, without sharing the stream.
    inputDevice: () => input?.track?.getSettings(),
    inputChannels: () => input?.channels ?? 0,

    /** How many channels of the song can be recorded, which `use` counts from `SONG`. They need no input. */
    async song(channels) {
      songs = channels
      if (!channels && input && !input.channels) return close()
      if (!input) return channels ? openSong() : undefined
      listenToSong(channels ? input.node : null)
      input.node.port.postMessage({ type: 'song', channels })
    },

    /** Lets go of the input. A recording in progress ends, and `stop` still returns it. */
    close,

    /**
     * Records from exactly `at`, or at once if that has passed; the result's `startTime` tells which. Every few seconds
     * `onPiece(frame, channels)` gets a copy of what came since, from that frame of the context on. `use` lists the channels
     * to record, from 0, or it is all of them. They are recorded together, frame by frame. `onBegin(frame)` hears
     * that it has begun; with `sound` it waits for the first sound of the song.
     * With `wait` as `{ mark, quiet }` it begins half a second before the input gets louder than the level `mark`, and ends
     * after `quiet` seconds below it, 0 for never. `onEnd()` hears of that, and can start the next at once: what sounds
     * meanwhile is not lost. The result has a `stop` like that of the recorder, for this recording only.
     */
    start(at = context.currentTime, onPiece = null, use, { sound = false, wait = null, onBegin = null, onEnd = null } = {}) {
      // An unchanged routing sends no new song() request. The failed node already loaded the worklet.
      if (retrySong && use?.every((channel) => channel >= SONG)) connectSong()
      requireReady()
      const missing = use?.find((channel) => (channel < SONG ? !(channel < input.channels) : !(channel < SONG + songs)))
      if (missing !== undefined) throw Error(`There is no input ${missing + 1} of this device, only ${input.channels}.`)
      begin(frameOf(at), onPiece, use, { sound, wait, onBegin, onEnd })
      if (input.track?.muted) onProblem(MUTED, false)
      const mine = take
      return { stop: () => stop(mine, context.currentTime, null) }
    },

    /** Moves the level that recordings with `wait` listen for. */
    mark(level) {
      input?.node.port.postMessage({ type: 'mark', mark: level })
    },

    /**
     * Ends the recording exactly at `at`, which may be in the future; a second call can end it sooner. Resolves to
     * `{ rate, channels, startTime }`, with empty channels if it was stopped before it began. `fit(frame)` can move the
     * end: it gets the context's frame after the last one and answers with another, up to which there is silence.
     */
    async stop(at = context.currentTime, fit = null) {
      if (!take || measuring) throw Error('Nothing is being recorded.')
      return stop(take, at, fit)
    },

    /** A copy of what has arrived of the recording so far, as `{ startTime, channels }`. */
    soFar(since = 0) {
      const { audio } = take
      const from = Math.min(audio.next, Math.max(audio.from, since))
      return { startTime: from / rate, channels: audio.copy(from, audio.next) }
    },

    /** Whether sound is being recorded or waiting for its start time. */
    recording,

    /** Ends a recording because the sound is gone, for the reason `text`. `stop` returns what there is. */
    interrupt,

    /** Lets the input be heard, where `listen` sends it. Off at first: a microphone near speakers howls. */
    monitor(on) {
      monitoring = on
      if (!measuring) setMonitor(on)
    },

    /**
     * The browser's own estimate of the delay in seconds, from playing a sound to having it recorded. `input` is null
     * when the browser does not say, and `total` is then too small.
     */
    latency() {
      if (driver) {
        const { in: from, out, margin } = driver.info
        return { total: (from + out + margin) / rate, input: from / rate, output: (out + margin) / rate }
      }
      const output = (context.baseLatency || 0) + outputDelay(context)
      const from = input?.track?.getSettings().latency ?? null
      return { total: output + (from ?? 0), output, input: from }
    },

    /**
     * Measures that delay with a quiet test sound of about two seconds, through a cable or the air. Resolves to
     * seconds, or throws if the sound was not clearly heard. Move recordings earlier by this much. Through the air, it
     * includes about 3 ms for each metre between speaker and microphone.
     */
    measureLatency: () => measure(),

    /** Checks the chosen input for ten seconds. Aborting the signal stops the sound and the capture. */
    checkInput: (use, signal) => measure(use, signal),
  }
}

// The frame of the engine at a time of the song, rounded as `to_frame` in engine/plan.blood does.
const engineFrame = (seconds, rate) => Math.floor(seconds * rate + 0.5001)

/**
 * Finds the takes in a recording from frame `from` to `end` of the context, in which the player heard the song begin at
 * frame `played`. `loop` is `{ start, end }` in seconds if the song went round it, each round being a take. Returns what
 * `app_take` needs, `{ offset, pass, takes, take }`, and as `end` where the recording should end: after a whole round.
 * `take` is the last round that was played to its end. With one take, `pass` is 0.
 * `marks` is `{ start, end }` in seconds from the start of the song if the take is only what lies between them: then a round
 * counts if it came past the first mark, and is played to its end at the second. A recording that never came there ends where it starts.
 */
export function findTakes({ from, end, played, loop, rate, marks = null }) {
  const one = { offset: (played - from) / rate, pass: 0, takes: 1, take: 0, end }
  if (!Number.isFinite(played)) return one
  if (marks) return findMarked(one, { end, played, loop, rate, marks })
  if (!loop) return one
  const pass = engineFrame(loop.end, rate) - engineFrame(loop.start, rate)
  const full = Math.floor((end - played) / pass)
  if (full < 1) return one
  const rest = end - played - full * pass
  const takes = full + (rest >= LEAST_TAKE_SECONDS * rate ? 1 : 0)
  const fitted = { ...one, end: Math.ceil(played + takes * pass) }
  if (takes === 1) return fitted
  const gone = Math.max(0, takes - MAX_TAKES)
  return { ...fitted, offset: one.offset + (gone * pass) / rate, pass: pass / rate, takes: takes - gone, take: full - 1 - gone }
}

function findMarked(one, { end, played, loop, rate, marks }) {
  const least = Math.min(marks.start + LEAST_TAKE_SECONDS, marks.end) * rate
  const tail = AFTER_MARK_SECONDS * rate
  const pass = loop ? engineFrame(loop.end, rate) - engineFrame(loop.start, rate) : Infinity
  const full = Math.floor((end - played) / pass)
  const rest = end - played - (full && full * pass)
  const takes = full + (rest >= least ? 1 : 0)
  if (!takes) return { ...one, end: Math.floor(played) }
  if (takes === 1) return { ...one, end: Math.floor(Math.min(end, played + marks.end * rate + tail)) }
  const last = rest >= marks.end * rate ? takes - 1 : full - 1
  const gone = Math.max(0, takes - MAX_TAKES)
  // The last round is whole, and a little of the next one follows if there is any.
  const whole = Math.ceil(played + takes * pass)
  return {
    end: Math.max(whole, Math.floor(Math.min(end, whole + tail))),
    offset: one.offset + (gone * pass) / rate,
    pass: pass / rate,
    takes: takes - gone,
    take: last - gone,
  }
}

/**
 * Records a take of the song: starts `recorder` at once, then the song through `count()`, which resolves to the context's
 * `{ frame, latency }` of its first frame (see `count` in audio.js). `delay()` is the time in seconds from playing a sound
 * to having it recorded. `loop` and `marks` are as in `findTakes`. `keep` stores what there is in case the page is lost: `begin(info)`
 * gets `{ rate, played, loop }` once the song is counted in, and `piece(frame, channels)` the sound. `use` lists the channels to
 * record, as in `start` of the recorder. With `sound`, the song is left alone and the take starts with its first sound.
 */
export function startTake(recorder, rate, count, delay, { loop = null, marks = null, keep = null, use, sound = false } = {}) {
  // Pieces that came before the song was counted in.
  let early = []
  // The song is recorded in the frame in which it sounds, so it must not begin before the recording has.
  const waits = sound || use?.some((channel) => channel >= SONG)
  let heard = null
  const begun = waits && new Promise((resolve) => (heard = resolve))
  recorder.start(undefined, keep && ((...piece) => (early ? early.push(piece) : keep.piece(...piece))), use, { sound, onBegin: heard })
  // When the song's first frame, as the player heard it, is in the recording.
  let played = Infinity
  let found = null
  const first = sound ? begun.then((frame) => ({ frame, latency: 0 })) : begun ? begun.then(count) : count()
  const started = first.then(({ frame, latency }) => {
    if (frame < 0) throw Error('The song could not start, so nothing was recorded.')
    played = frame + latency + (sound ? 0 : delay() * rate)
    if (!keep) return
    keep.begin({ rate, played, loop })
    for (const piece of early) keep.piece(...piece)
    early = null
  })
  return {
    /** Resolves once the song is counted in; rejects if it cannot start. */
    started,

    /**
     * Resolves to the recording with `offset`, the second in it where the take starts, and `pass`, `takes` and `take` of
     * `findTakes`, and with `gaps`, the frames `{ at, frames }` where sound is missing. If `offset` is past its end, there is no take.
     */
    async stop() {
      const { channels, startTime, gaps = [] } = await recorder.stop(undefined, (end) => {
        // Only once: after a failure this is asked again with the end it gave.
        found ??= findTakes({ from: 0, end, played, loop, rate, marks })
        return found.end
      })
      const { pass, takes, take, offset } = found
      return { rate, channels, startTime, gaps, pass, takes, take, offset: offset - startTime }
    },
  }
}

// Allow the largest MIDI advance (500 ms) and the scheduler's lead time, then leave a second for releases.
const COUNT = 0.65
const TAIL = 1

/** Clock time to record one synth, excluding setup and storing the result. */
export const returnSeconds = ({ start, end }, delay) => COUNT + end - start + TAIL + delay

/** Capture a real-time hardware part. Only the active stretch goes to the device. Frozen audio begins at song zero. */
export async function recordSynth(row, { recorder, midiOut, context, delay, channels, signal, progress, paused, heard = false,
  wait = () => new Promise(resolve => setTimeout(resolve, 20)) }) {
  const rate = context.sampleRate
  const first = Math.round(row.start * rate)
  const frames = Math.round((row.end + TAIL) * rate)
  const frame = Math.round((context.currentTime + COUNT) * rate)
  const until = (frame + frames - first) / rate + delay
  signal.throwIfAborted()
  const take = startTake(recorder, rate, async () => ({ frame, latency: 0 }), () => delay, { use: channels })
  let player, stopped = false
  try {
    await take.started
    player = midiOut.record(row.hardware, row.start, frame / rate)
    // Keep only audio up to the last successful MIDI step. A background tab can miss many steps.
    let safe = 0
    while (context.currentTime < until && !paused?.()) {
      signal.throwIfAborted()
      if (context.state !== 'running' || !recorder.recording()) throw Error('The audio input or clock stopped')
      player.step()
      safe = Math.max(0, Math.floor((context.currentTime - delay) * rate) - frame)
      progress?.(until - context.currentTime)
      await wait()
    }
    signal.throwIfAborted()
    player.stop()
    player = null
    stopped = true
    const made = await take.stop()
    signal.throwIfAborted()
    const skip = Math.round(made.offset * rate)
    if (paused?.()) {
      const partial = made.channels.map(data => skip < 0 ? new Float32Array(0) : data.subarray(skip, skip + safe))
      return { rate, channels: partial, paused: true }
    }
    if (skip < 0 || !made.channels.length || made.channels[0].length < skip + frames - first) {
      throw Error('The recording ended too soon')
    }
    const sides = made.channels.map(data => {
      const result = new Float32Array(frames)
      const part = data.subarray(skip, skip + frames - first)
      if (!heard) heard = part.some(value => Math.abs(value) > 1e-5)
      result.set(part, first)
      return result
    })
    if (!heard) throw Error('Nothing was heard. Check the input and output of the synth')
    return { rate, channels: sides }
  } finally {
    player?.stop()
    if (!stopped) await take.stop().catch(() => {})
  }
}
