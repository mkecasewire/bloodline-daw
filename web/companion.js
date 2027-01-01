// The page's side of the companion app that runs VST3 plugins. The protocol is in docs/design/companion.md.
import { desktop } from './desktop.js'
import { CompanionSocket } from './companion-socket.js'

export const COMPANION_URL = 'ws://127.0.0.1:47813/'

/** Shared by the plugin connection and the second connection for a sound driver. Never persist the desktop key. */
export const companionAddress = (key, host = desktop) => host ? host.ask('companion') : { url: COMPANION_URL, key }

const HEAD = 48
// Of a note, and of a point of a setting's course.
const NOTE = 16
// Bytes of a file in one answer.
const PART = 256 * 1024
const [AUDIO, STATE, VST2_STATE, SIDE_AUDIO, PAIR_AUDIO] = [1, 2, 3, 5, 6]
// Parts of a file on their way at once.
const PARTS = 4
const GONE = 'The companion app has stopped.'

/**
 * Connects to the companion. Resolves to null if it is not running, or if the browser blocks it: the two look the same.
 * `key` is what an earlier `enterCode` returned. `onEvent` gets the events of the protocol, `onClose` is called once at the end.
 */
export async function connectCompanion({ key, url = COMPANION_URL, onEvent = () => {}, onClose = () => {}, driverBlock, Socket = CompanionSocket } = {}) {
  let socket
  try {
    socket = new Socket(url)
  } catch {
    return null
  }
  socket.binaryType = 'arraybuffer'
  const opened = await new Promise((resolve) => {
    socket.onopen = () => resolve(true)
    socket.onerror = socket.onclose = () => resolve(false)
  })
  if (!opened) return null

  const waiting = new Map()
  let last = 0
  let closed = false
  let setsFound
  // The folder whose names are on their way. One waits for the other.
  let listed
  let lastList = Promise.resolve()
  const settle = (re, action) => {
    const promise = waiting.get(re)
    waiting.delete(re)
    if (promise) action(promise)
  }
  /** Nobody will answer what one plugin, or all of them, had still to do. */
  const drop = (plugin, why, crashed = false) => {
    for (const [re, promise] of waiting) {
      if (plugin === undefined || promise.plugin === plugin) settle(re, ({ reject }) => reject(Object.assign(new Error(why), { crashed })))
    }
  }
  socket.onmessage = ({ data }) => {
    if (driverBlock && typeof data !== 'string') return driverBlock(data, socket)
    if (typeof data !== 'string') return settle(new DataView(data).getUint32(4, true), ({ resolve }) => resolve(data))
    const message = JSON.parse(data)
    if (!('re' in message)) {
      if (message.event === 'sets') {
        // A search that was stopped may still say so after the next one began.
        if (message.search !== setsFound?.search) return
        if (message.files.length) setsFound.onFiles(message.files)
        if (message.asks) setsFound.onAsk()
        if (message.refused) setsFound.reject(new Error('The Bloodline Companion may not look for sets. You can allow it in its own window.'))
        if (message.done) setsFound.resolve()
        return
      }
      if (message.event === 'samples') {
        if (message.list !== listed?.list) return
        if (message.paths.length) listed.onPaths(message.paths)
        if (message.gone) listed.reject(new Error('It is not there. Is its drive connected?'))
        if (message.done) listed.resolve()
        return
      }
      if (message.event === 'gone') drop(message.plugin, 'The plugin crashed.', true)
      return onEvent(message)
    }
    // It opened after all, but nobody waits for it any more.
    if (message.plugin && !waiting.has(message.re)) return void ask(`close ${message.plugin}`).catch(() => {})
    settle(message.re, ({ resolve, reject }) => ('error' in message ? reject(Object.assign(new Error(message.error), { crashed: message.error === 'The plugin crashed while it opened' })) : resolve(message)))
  }
  socket.onerror = null
  socket.onclose = () => {
    closed = true
    drop(undefined, GONE)
    setsFound?.reject(new Error(GONE))
    listed?.reject(new Error(GONE))
    onClose()
  }

  const send = (make, plugin) =>
    new Promise((resolve, reject) => {
      if (closed) return reject(new Error(GONE))
      last = (last % 999_999_999) + 1
      waiting.set(last, { resolve, reject, plugin })
      socket.send(make(last))
    })
  const ask = (words, plugin) => send((re) => `${re} ${words}`, plugin)
  const message = (kind, re, plugin, size) => {
    const view = new DataView(new ArrayBuffer(HEAD + size))
    view.setUint32(0, kind, true)
    view.setUint32(4, re, true)
    view.setUint32(8, plugin, true)
    return view
  }

  /** What an import uses of a `File`. `look` asks for its size, `read(at)` for a part of it. */
  const fileFrom = async (path, look, read) => {
    const { size } = await ask(look)
    return {
      name: path.split(/[\\/]/).at(-1),
      size,
      async arrayBuffer() {
        const bytes = new Uint8Array(size)
        let next = 0
        const work = async () => {
          while (next < size) {
            const at = next
            next += PART
            const part = new Uint8Array(await ask(read(at)), HEAD)
            if (part.length !== Math.min(PART, size - at)) throw new Error('The file has changed.')
            bytes.set(part, at)
          }
        }
        await Promise.all(Array.from({ length: PARTS }, work))
        return bytes.buffer
      },
    }
  }

  const hello = await ask(`hello ${/^[0-9a-f]{64}$/.test(key) ? key : '-'}`).catch(() => null)
  if (!hello) return null
  if (hello.version !== 1) {
    socket.close()
    throw new Error('The companion app and Bloodline do not fit together. Update the companion app.')
  }

  return {
    paired: hello.paired,
    drivers: !!hello.drivers,
    listDrivers: async () => (await ask('drivers')).drivers,
    driver: (words) => ask(`driver ${words}`),
    /** Whether it runs instruments. Its first version does not. */
    notes: !!hello.notes,
    /** Whether it lists the settings of plugins and moves them. Earlier versions do not. */
    settings: !!hello.settings,
    /** Whether it passes the bend and modulation wheels on to instruments. */
    wheels: !!hello.wheels,
    /** Whether it tells which knobs a hand holds in a plugin's window, and moves knobs there. Earlier versions do not. */
    hands: !!hello.hands,
    /** Whether it takes sound for a second input of a plugin, and tempo changes. Earlier versions do not. */
    sides: !!hello.sides,
    /** Whether it takes bars shorter than a beat, such as 3/16. Earlier versions refuse them. */
    shortBars: !!hello.shortBars,
    /** Whether it reads the audio files that a song names. Earlier versions do not. */
    files: !!hello.files,
    /** Whether it lists the Live sets of this computer. Earlier versions do not. */
    sets: !!hello.sets,
    /** Whether it lists folders of sounds that the user chooses in its window. Earlier versions do not. */
    folders: !!hello.folders,
    /** The companion shows a code for the user to type into the page. */
    async showCode() {
      await ask('pair')
    },
    /** Pairs this page. Returns the key to connect with from now on. */
    async enterCode(code) {
      const digits = String(code).replace(/\D/g, '')
      const { key: made } = await ask(`code ${digits || '-'}`)
      this.paired = true
      return made
    },
    list: () => ask('list'),
    async scan() {
      await ask('scan')
    },
    /** Opens a plugin of the list. The answer's `plugin` is its number in every other call. An aborted `signal` gives it up. */
    open(id, sampleRate, signal) {
      const answer = ask(`open ${id} ${sampleRate}`)
      const re = last
      signal?.addEventListener('abort', () => {
        if (!waiting.has(re)) return
        settle(re, ({ reject }) => reject(new Error('The plugin was closed.')))
        // An earlier companion does not know this, and closes it once it is open.
        ask(`cancel ${re}`).catch(() => {})
      })
      return answer
    },
    async show(plugin) {
      await ask(`show ${plugin}`, plugin)
    },
    async hide(plugin) {
      await ask(`hide ${plugin}`, plugin)
    },
    /** Forgets reverb tails and the like, before audio from another place in the song. */
    async reset(plugin) {
      await ask(`reset ${plugin}`, plugin)
    },
    /** Switches the second input of a plugin on or off, if the answer of `open` has `side`. It forgets tails like `reset`. */
    async listen(plugin, on) {
      await ask(`listen ${plugin} ${on ? 1 : 0}`, plugin)
    },
    async close(plugin) {
      await ask(`close ${plugin}`)
      drop(plugin, 'The plugin was closed.')
    },
    /** The plugin's settings, to keep in the project. */
    state: async (plugin) => new Uint8Array(await ask(`state ${plugin}`, plugin), HEAD).slice(),
    /** The settings that automation can move, as `{ id, name, value }` with values from 0 to 1. */
    settingsOf: async (plugin) => (await ask(`settings ${plugin}`, plugin)).settings,
    /** How a plugin writes values of a setting, at most 1,024 at once; empty where it does not say. */
    texts: async (plugin, setting, values) => (await ask(`text ${plugin} ${setting} ${values.map((x) => x.toFixed(9)).join(' ')}`, plugin)).texts,
    /** Moves knobs in the plugin's window to `{ setting, value }`, except for those that a hand holds. The sound stays as it is. */
    async follow(plugin, knobs) {
      await ask(`follow ${plugin} ${knobs.map(({ setting, value }) => `${setting} ${value.toFixed(9)}`).join(' ')}`, plugin)
    },
    /** `vst2` is the plugin's VST2 id, if its VST2 version saved these settings. */
    async setState(plugin, bytes, vst2) {
      await send((re) => {
        const view = message(vst2 === undefined ? STATE : VST2_STATE, re, plugin, bytes.length)
        if (vst2 !== undefined) view.setUint32(44, vst2, true)
        new Uint8Array(view.buffer, HEAD).set(bytes)
        return view.buffer
      }, plugin)
    },
    /**
     * Processes stereo audio, at most 65,536 frames at once. `at` is its place in the song in frames. `count` in the answer is
     * the number of the newest edit that the audio already includes. `notes` are the keys that an instrument presses and lets
     * go, in order: `{ at, key, velocity }` with the frame in this audio, and velocity 0 to let go. `moves` are points
     * `{ at, setting, value }`, one setting after the other, with straight lines between them. `side` has the two channels
     * for the second input, which gets silence without it.
     */
    async process(plugin, { left, right, side, at, bpm, beatsPerBar, notes = [], moves = [], pairs = 1 }) {
      if (!Number.isInteger(pairs) || pairs < 1 || pairs > 8 || (pairs > 1 && side)) throw Error('Invalid plugin output count.')
      const frames = left.length
      const channels = side ? [left, right, ...side] : [left, right]
      const after = HEAD + frames * 4 * channels.length
      const data = await send((re) => {
        const view = message(pairs > 1 ? PAIR_AUDIO : side ? SIDE_AUDIO : AUDIO, re, plugin, after - HEAD + (notes.length + moves.length) * NOTE)
        view.setUint32(12, frames, true)
        view.setFloat64(16, at, true)
        view.setFloat64(24, bpm, true)
        view.setFloat64(32, beatsPerBar, true)
        view.setUint32(40, moves.length, true)
        view.setUint32(44, notes.length, true)
        for (const [i, data] of channels.entries()) new Float32Array(view.buffer, HEAD + i * frames * 4, frames).set(data)
        for (const [i, note] of notes.entries()) {
          const place = after + i * NOTE
          view.setUint32(place, note.at, true)
          view.setUint32(place + 4, note.key, true)
          view.setFloat32(place + 8, note.velocity, true)
        }
        for (const [i, move] of moves.entries()) {
          const place = after + (notes.length + i) * NOTE
          view.setUint32(place, move.at, true)
          view.setUint32(place + 4, move.setting, true)
          view.setFloat64(place + 8, move.value, true)
        }
        return view.buffer
      }, plugin)
      const header = new DataView(data)
      if (data.byteLength !== HEAD + frames * pairs * 8 ||
        (pairs > 1 && (header.getUint32(0, true) !== PAIR_AUDIO || header.getUint32(44, true) !== pairs || header.getUint32(12, true) !== frames))) {
        throw Error('Unexpected plugin output layout.')
      }
      const pair = (bus) => [0, 1].map((side) => new Float32Array(data, HEAD + (bus * 2 + side) * frames * 4, frames))
      return {
        ...(pairs > 1 ? { outputs: Array.from({ length: pairs }, (_, i) => pair(i)) } : {}),
        left: new Float32Array(data, HEAD, frames),
        right: new Float32Array(data, HEAD + frames * 4, frames),
        count: new DataView(data).getUint32(40, true),
      }
    },
    /**
     * An audio file of this computer by its whole path, with what an import uses of a `File`. It is read only when it is
     * needed. Rejects if there is none that the companion may read.
     */
    file: (path) => fileFrom(path, `look ${path}`, (at) => `read ${at} ${path}`),
    /**
     * Looks for Ableton Live sets on all drives of this computer. `onFiles` gets them as `{ path, size, time }` while it looks,
     * with the time of the last change in milliseconds. `onAsk` is called if the companion first asks the user, who has to allow
     * this there. Resolves at the end, or after `stopSets`; rejects if it is not allowed.
     */
    findSets: (onFiles, onAsk = () => {}) =>
      new Promise((resolve, reject) => {
        ask('sets').catch(reject)
        // Known before the answer, because the first event may come together with it.
        setsFound = { search: last, onFiles, onAsk, resolve, reject }
      }),
    stopSets: () => ask('sets stop'),
    /** The user chooses a folder of sounds in the companion's window. Resolves to `{ id, name }`, or undefined if they do not. */
    chooseFolder: async () => (await ask('folder')).folder,
    async forgetFolder(id) {
      await ask(`folder forget ${id}`)
    },
    /** Lists the audio files in a chosen folder: `onPaths` gets their paths from the folder on. Rejects if it is not there or was taken back. */
    samples(id, onPaths) {
      const list = () =>
        new Promise((resolve, reject) => {
          ask(`samples ${id}`).catch(reject)
          listed = { list: last, onPaths, resolve, reject }
        })
      return (lastList = lastList.then(list, list))
    },
    /** Like `file`, for a path from a chosen folder on. */
    sample: (id, path) => fileFrom(path, `sample ${id} ${path}`, (at) => `piece ${at} ${id} ${path}`),
    /** A port for the sound of an instrument that is played by hand, through the plugins with these numbers. */
    stream: (chain) => socket.stream(chain),
    end: () => socket.close(),
  }
}
