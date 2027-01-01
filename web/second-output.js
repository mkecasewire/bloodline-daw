// The second output: what only the player hears, through other channels of the same device or through another device.
// Both choices are settings of this browser. The engine keeps the sound itself apart; see engine/second.blood.

// The numbers of `bl_second`.
export const SECOND = { off: 0, marked: 1, whole: 2 }
// As many as the app takes.
const MOST = 16
const ALIASES = ['', 'default', 'communications']
// Seconds between a sound at the main device and its way to another one, and the most after a computer was too busy.
const WAIT_S = 0.04
const WAIT_MOST_S = 0.2
// Frames of the fade before a gap and after it.
const FADE = 128
const RING = 1 << 16
// How much faster or slower it plays: 5% of the seconds that are missing or too many, and never so much that one hears it.
const PULL = 0.05
const PULL_MOST = 0.002

/** Plays at the pace of one clock what comes at the pace of another. It only bends its speed a little, and fades where sound is missing. */
export class ClockFollower {
  #left = new Float32Array(RING)
  #right = new Float32Array(RING)
  #written = 0
  #read = 0
  #gain = 0
  #playing = false
  #leaving = false
  #short = false
  #average = 0

  constructor(inRate, outRate) {
    this.inRate = inRate
    this.outRate = outRate
    this.wait = WAIT_S * inRate
  }

  push(left, right) {
    for (let i = 0; i < left.length; i++) {
      this.#left[(this.#written + i) & (RING - 1)] = left[i]
      this.#right[(this.#written + i) & (RING - 1)] = right[i]
    }
    this.#written += left.length
  }

  /** Frames that wait to be played. */
  get waiting() {
    return this.#written - this.#read
  }

  pull(left, right) {
    left.fill(0)
    right.fill(0)
    if (!this.#playing) {
      if (this.waiting < this.wait) return
      this.#read = this.#written - this.wait
      this.#average = this.wait
      this.#playing = true
      this.#leaving = false
    }
    this.#average += (this.waiting - this.#average) * Math.min(1, left.length / this.outRate)
    const off = ((this.#average - this.wait) / this.inRate) * PULL
    const step = (this.inRate / this.outRate) * (1 + Math.max(-PULL_MOST, Math.min(PULL_MOST, off)))
    // After a long pause of this side, go on with what is new.
    if (this.waiting > this.wait + this.inRate / 4) this.#leaving = true
    for (let i = 0; i < left.length; i++) {
      if (!this.#leaving && this.waiting < FADE * step + 4) this.#leaving = this.#short = true
      this.#gain = Math.max(0, Math.min(1, this.#gain + (this.#leaving ? -1 : 1) / FADE))
      if (this.#leaving && !this.#gain) {
        this.#playing = false
        if (this.#short) this.wait = Math.min(WAIT_MOST_S * this.inRate, this.wait * 1.5)
        this.#short = false
        return
      }
      left[i] = this.#gain * at(this.#left, this.#read)
      right[i] = this.#gain * at(this.#right, this.#read)
      this.#read += step
    }
  }
}

/** The value between two frames, on a smooth curve through the two on either side (Catmull and Rom). */
function at(ring, place) {
  const i = Math.floor(place)
  const t = place - i
  const b = ring[i & (RING - 1)]
  if (!t) return b
  const a = ring[(i - 1) & (RING - 1)]
  const c = ring[(i + 1) & (RING - 1)]
  const d = ring[(i + 2) & (RING - 1)]
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
}

// Mix only at the listener's end, beyond the engine, recording outlets and (on another device) the clock follower.
function listener(context, destination) {
  const music = context.createGain()
  music.connect(destination)
  function talk(stream) {
    const mic = context.createMediaStreamSource(stream)
    // A splitter would otherwise send a mono microphone to the left ear alone.
    const voice = new GainNode(context, { channelCount: 2, channelCountMode: 'explicit' })
    mic.connect(voice)
    voice.connect(destination)
    music.gain.value = 10 ** (-12 / 20)
    return () => {
      mic.disconnect()
      voice.disconnect()
      music.gain.value = 1
    }
  }
  return { music, talk }
}

/** Gives the second output channels `at` and `at + 1` of the context's own device. Everything else stays on the first two. */
function openPair(context, at, audio) {
  const { destination } = context
  const { channelCount, channelInterpretation } = destination
  // Sounds of one channel are for both speakers, which a device with many channels does not do by itself.
  const main = new GainNode(context, { channelCount: 2, channelCountMode: 'explicit' })
  const split = new ChannelSplitterNode(context, { numberOfOutputs: 2 })
  const pair = new ChannelMergerNode(context, { numberOfInputs: at + 2 })
  function close() {
    audio.connectSecond(null)
    pair.disconnect()
    delete context.destination
    destination.channelInterpretation = channelInterpretation
    destination.channelCount = channelCount
  }
  try {
    destination.channelInterpretation = 'discrete'
    destination.channelCount = destination.maxChannelCount
    main.connect(destination)
    Object.defineProperty(main, 'maxChannelCount', { get: () => destination.maxChannelCount })
    // Whatever plays beside the engine finds its way through this.
    Object.defineProperty(context, 'destination', { configurable: true, value: main })
    split.connect(pair, 0, at)
    split.connect(pair, 1, at + 1)
    pair.connect(destination)
    const { music, talk } = listener(context, split)
    audio.connectSecond(music)
    return { context, close, talk, resume() {} }
  } catch (error) {
    close()
    throw error
  }
}

/** Gives it another device, which has a clock of its own. `onLost()` hears when that ends by itself. */
async function openDevice(context, id, audio, newContext, onLost) {
  const other = newContext({ latencyHint: 'interactive', sampleRate: context.sampleRate })
  let send = null, output
  let closed = false
  function close() {
    if (closed) return
    closed = true
    audio.connectSecond(null)
    send?.port.postMessage(null)
    send?.disconnect()
    if (other.state !== 'closed') other.close().catch(() => {})
  }
  try {
    // Nothing is connected before this, so nothing can come out of the speakers.
    await other.setSinkId(id)
    const url = new URL('./second-worklet.js', import.meta.url)
    await Promise.all([context.audioWorklet.addModule(url), other.audioWorklet.addModule(url)])
    send = new AudioWorkletNode(context, 'bloodline-second-send', { channelCount: 2, channelCountMode: 'explicit', outputChannelCount: [1] })
    const play = new AudioWorkletNode(other, 'bloodline-second-play', {
      numberOfInputs: 0, outputChannelCount: [2], processorOptions: { rate: context.sampleRate },
    })
    const { port1, port2 } = new MessageChannel()
    send.port.postMessage(port1, [port1])
    play.port.postMessage(port2, [port2])
    output = listener(other, other.destination)
    play.connect(output.music)
    // It is silent there, but a browser may leave out a node that leads nowhere.
    send.connect(context.destination)
    const lost = () => {
      if (closed) return
      close()
      onLost()
    }
    play.onprocessorerror = lost
    other.addEventListener('error', lost)
    other.addEventListener('statechange', () => {
      if (other.state === 'closed') lost()
    })
    audio.connectSecond(send)
  } catch (error) {
    close()
    throw error
  }
  const resume = () => {
    if (other.state !== 'running' && other.state !== 'closed') other.resume().catch((error) => console.info('The second output is waiting:', error.message))
  }
  resume()
  return { context, close, resume, talk: output.talk }
}

const NO_TALK = 'Talking does not work through an ASIO driver yet.'
/** Another pair of the driver that plays. Its worker already has the sound of the engine, on the same clock. */
const driverPair = (context) => ({
  context, close() {}, resume() {},
  talk() { throw Error(NO_TALK) },
})

/**
 * `driver` has `running()` and `second()` of `web/sound-driver.js`. `audio` has `context()`, `connectSecond(node)` and `second({ what, marks })`. `onChange({ names, chosen, whole })` hears about the list:
 * `chosen` is 0 for no second output, otherwise a place in `names` counted from 1. `missing(text)` says that the chosen one is not there, until
 * it gets an empty text.
 */
export function createSecondOutput({ audio, driver, media, settings, onChange, missing, onLeave = () => {}, newContext = (options) => new AudioContext(options) }) {
  let choices = []
  let open = null
  let marks = []
  // What the engine was told last.
  let told = ''
  // The device whose sound ended by itself. It is not tried again before the devices change.
  let ended = null
  let waiting = Promise.resolve()

  function tell() {
    const what = !settings.get('second') ? SECOND.off : settings.get('secondWhole') ? SECOND.whole : SECOND.marked
    const text = `${what} ${marks}`
    if (text === told) return
    told = text
    audio.second({ what, marks })
  }

  function close() {
    onLeave()
    open?.close()
    open = null
  }

  async function list(context, running) {
    // The engine is with the driver then, and not in the context, so no other device can have it.
    if (running) return running.pairs.map(({ at, name }) => ({ kind: 'driver', id: running.id, at, name })).slice(0, MOST - 1)
    const all = media?.enumerateDevices ? (await media.enumerateDevices()).filter(({ kind }) => kind === 'audiooutput') : []
    const used = all.find(({ deviceId }) => deviceId === (context.sinkId || 'default'))
    // The computer's default is in the list twice, the first time with a word before its name.
    const same = (device) => !!used && (device.deviceId === used.deviceId || (used.deviceId === 'default' && device.groupId === used.groupId && used.label.endsWith(device.label)))
    // Other channels of whatever device comes next could be speakers, so a choice of channels is only for this one.
    const main = `${used?.groupId ?? ''} ${used?.label ?? ''} ${context.destination.maxChannelCount}`
    const pairs = []
    for (let first = 2; first + 2 <= context.destination.maxChannelCount; first += 2) {
      pairs.push({ kind: 'pair', at: first, main, name: `Channels ${first + 1} and ${first + 2} of the main device` })
    }
    const others = typeof context.setSinkId === 'function'
      ? all.filter((device) => device.label && !ALIASES.includes(device.deviceId) && !same(device)).map((device) => ({ kind: 'device', id: device.deviceId, name: device.label.replaceAll('\n', ' ') }))
      : []
    return [...pairs, ...others].slice(0, MOST - 1)
  }

  function find(wanted) {
    if (!wanted) return
    if (wanted.kind === 'pair') return choices.find(({ kind, at, main }) => kind === 'pair' && at === wanted.at && main === wanted.main)
    if (wanted.kind === 'driver') return choices.find(({ kind, id, at }) => kind === 'driver' && id === wanted.id && at === wanted.at)
    const devices = choices.filter(({ kind }) => kind === 'device')
    // A browser may give a device a new id.
    return devices.find(({ id }) => id === wanted.id) ?? devices.find(({ name }) => name === wanted.name)
  }

  async function update() {
    let running = driver?.running()
    // It says so when it is done.
    if (running === 'opening') return tell()
    // Before the driver opens again, what only the player may hear leaves the main sound.
    tell()
    await driver?.second()
    running = driver?.running()
    const context = audio.context()
    choices = await list(context, running)
    const wanted = settings.get('second')
    const found = find(wanted)
    const key = found && (found.kind === 'device' ? `device ${found.id}` : `${found.kind} ${found.at}`)
    if (open && (open.context !== context || open.key !== key)) close()
    if (found && !open && ended !== key) {
      try {
        open = found.kind === 'driver' ? driverPair(context) : found.kind === 'pair'
          ? openPair(context, found.at, audio)
          : await openDevice(context, found.id, audio, newContext, () => {
            onLeave()
            open = null
            ended = key
            queue(update)
          })
        open.key = key
      } catch (error) {
        console.warn('The second output was not opened.', error)
        ended = key
      }
    }
    missing(wanted && !open ? `${wanted.name} is not available as the second output, so nobody hears the click and what is marked Listen first. The main sound goes on without them.` : '')
    const names = choices.map(({ name }) => name)
    if (wanted && !found) names.push(`${wanted.name} (not there now)`)
    onChange({ names, chosen: !wanted ? 0 : found ? choices.indexOf(found) + 1 : names.length, whole: !!settings.get('secondWhole') })
  }

  // One after the other, because opening a device takes a while.
  function queue(work) {
    const mine = waiting.then(work)
    waiting = mine.catch(() => {})
    return mine
  }

  return {
    /** Looks for the devices again, and opens or closes what was chosen. */
    refresh: () => queue(() => {
      ended = null
      return update()
    }),

    /** Chooses a place in the last list; 0 is no second output. */
    use: (place) => queue(() => {
      const choice = choices[place - 1]
      // The place after them is a chosen one that is not there.
      if (choice || !place) {
        // Null says that a person wants none. Without the setting it was never chosen, or was lost.
        settings.set('second', choice ?? null)
        ended = null
      }
      return update()
    }),

    /** Takes what is marked, as ids of tracks and cells, and whether it has the whole mix too. */
    hold(list, whole) {
      marks = list
      settings.set('secondWhole', whole)
      tell()
    },

    /**
     * The same marks for a plan that is sent right after this. What is no longer marked stays out of Main until the engine has that plan,
     * because the one before may still play it.
     */
    holdForPlan(list) {
      marks = [...new Set([...marks, ...list])]
      tell()
      queueMicrotask(() => {
        marks = list
        tell()
      })
    },

    /** The ids of what only it has now, which an export leaves out. */
    only: () => (settings.get('second') ? marks : []),

    /** The main sound is about to go to another device, where these channels may be speakers. `refresh` opens it again. */
    leave: close,

    /** Check before asking for the microphone, as the listener may have gone away. */
    available: () => !!open,

    /** Why nobody can talk now, whatever is chosen. Undefined if they can. */
    refusesTalk: () => driver?.running() ? NO_TALK : undefined,

    /** Connects one held microphone, returning the function that restores the music. */
    talk(stream) {
      if (!open) throw Error('Choose an available second output before talking.')
      open.resume()
      return open.talk(stream)
    },

    /** After a gesture a browser lets sound begin. */
    resume: () => open?.resume(),
  }
}
