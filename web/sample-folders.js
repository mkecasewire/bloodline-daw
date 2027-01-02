// The person's own folders of sounds beside the built-in ones: reads their names, keeps them for the next start, and opens a
// file when visible, heard or placed. See "Own sample folders" in docs/architecture.md.
import { AUDIO_NAME, SYSTEM, readSound } from './gather.js'
import { whyNotStored, written } from './song-space.js'
import { factsFromName } from './tags.js'
import { workerFault } from './late.js'

// As `SampleRoot` in app/sample_folders.blood has them.
const STATE = { ready: 0, reading: 1, ask: 2, choose: 3, gone: 4, connect: 5 }
// What the companion says of a folder that the user took back there.
const TAKEN_BACK = 'Choose this folder again'
const MOST_FILES = 200000
const MOST_FOLDERS = 50000
const MAX_DEPTH = 60
// Names in one message to the app, and how often one goes there.
const NEWS_NAMES = 5000
const NEWS_MS = 150
// How long a search for similar sounds waits for the folders.
const LOOK_MS = 500
// Longer recordings are heard at their own tempo, because changing it takes too long.
const LONGEST_LOOP_S = 60
const MOST_BEATS = 256

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const byName = (a, b) => collator.compare(a, b) || (a < b ? -1 : 1)
const pause = () => new Promise((resolve) => setTimeout(resolve))

const done = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

/** What this browser keeps: the folders with the names in them, and the stars. A folder's handle can be kept in Chrome only. */
export function openSampleStore() {
  let opened
  const items = async (mode) => {
    opened ??= (() => {
      const request = indexedDB.open('bloodline-samples', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('items')
      return done(request)
    })()
    return (await opened).transaction('items', mode).objectStore('items')
  }
  return {
    async all() {
      const store = await items('readonly')
      const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())])
      return new Map(keys.map((key, i) => [key, values[i]]))
    },
    async put(key, value) {
      const store = await items('readwrite')
      store.put(value, key)
      await written(store.transaction)
    },
    async remove(key) {
      const store = await items('readwrite')
      store.delete(key)
      await written(store.transaction)
    },
  }
}

/** The audio files of a folder handle and all folders below as `{ parent, name, files }`, the nearest folders first. */
export async function* readFolders(top) {
  const open = [{ handle: top, parent: null, depth: 0 }]
  for (let at = 0; at < open.length; at++) {
    const { handle, parent, depth } = open[at]
    // Its handle is not needed again.
    open[at] = undefined
    const files = []
    const folders = []
    try {
      for await (const entry of handle.values()) {
        if (SYSTEM.test(entry.name)) continue
        if (entry.kind === 'directory') folders.push(entry)
        else if (AUDIO_NAME.test(entry.name) || /\.(dspreset|dslibrary)$/i.test(entry.name)) files.push(entry.name)
      }
    } catch (error) {
      // One that is locked or was just deleted does not end the rest.
      if (!at) throw error
    }
    yield { parent, name: handle.name, files: files.sort(byName) }
    if (depth < MAX_DEPTH && open.length + folders.length <= MOST_FOLDERS) {
      for (const handle of folders.sort((a, b) => byName(a.name, b.name))) open.push({ handle, parent: at, depth: depth + 1 })
    }
  }
}

/** Something like a folder handle for a list of paths such as `Packs/Kicks/Boom.wav`. All start with the same folder. */
export function treeOf(paths) {
  const folder = (name) => ({ kind: 'directory', name, inside: new Map(), async *values() { yield* this.inside.values() } })
  let top
  for (const path of paths) {
    const names = path.split('/')
    const file = names.pop()
    top ??= folder(names[0] ?? '')
    let at = top
    for (const name of names.slice(1)) {
      if (!at.inside.has(name)) at.inside.set(name, folder(name))
      at = at.inside.get(name)
    }
    if (at.inside) at.inside.set(`/${file}`, { kind: 'file', name: file })
  }
  return top
}

/** Changes the length and the pitch of audio in a worker of its own. */
function stretchInWorker({ rate, channels }, ratio, semitones) {
  const worker = new Worker(new URL('./stretch-job.js', import.meta.url), { type: 'module' })
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.error) reject(Error(data.error))
      else if (data.channels) resolve({ rate, channels: data.channels })
    }
    worker.onerror = (event) => reject(Error(workerFault(event)))
    worker.postMessage({ settings: { ratio, semitones }, rate, channels, offset: 0, dur: channels[0].length / rate })
  }).finally(() => worker.terminate())
}

/**
 * `app` has `news(news)`, `marks()`, `loadMarks(bytes)`, `heard(file, bpm, seconds)`, `beat(seconds)`,
 * `unkeyed(file, seconds)`, `key(file, tonic, minor, clear, next)` and `shift(file)`; see the exports `app_samples…`.
 * `findKey(sample)` resolves to what `harmony` in listen.js gives. `pickFolder()` resolves to a folder handle and is missing where a browser has none; `pickFiles()` resolves to
 * all files of a folder. Both resolve to nothing if the user changes their mind. `companion()` is the companion app if it is
 * there, and `connect()` looks for it. `playhead()` is that of the song. `takeBack(text)` ends what `inform(text)` shows.
 */
export function createSampleFolders({ app, pickFolder, pickFiles, companion = () => undefined, connect = async () => {}, decode, findTempo, findKey, stretch = stretchInWorker, playhead, report, inform, takeBack = () => {}, storage = openSampleStore() }) {
  const roots = []
  // Where every file is, by its number in the app: `[root, folder, name]`.
  const files = []
  let folders = 0
  let started
  // The file that was read last, because one is often heard and then placed.
  let last = {}
  // One search for a key at a time.
  let search = Promise.resolve()

  let out = { again: [], folders: [], files: [] }
  let names = 0
  let timer
  function send() {
    clearTimeout(timer)
    timer = undefined
    const news = { roots: roots.map(({ id, name, state }) => ({ id, name, state })), ...out }
    out = { again: [], folders: [], files: [] }
    names = 0
    if (!app.news(news)) report('The list of your sample folders could not be shown. Restart Bloodline.')
  }
  const tell = () => (timer ??= setTimeout(send, NEWS_MS))

  /** Tells the app about one more folder, in parts if it is large. */
  async function add(root, { parent, name, files: found }) {
    const at = folders++
    const path = parent === null ? '' : `${root.places[parent].path}${name}/`
    root.places.push({ at, path })
    out.folders.push({ at, root: root.id, name, ...(parent === null ? {} : { parent: root.places[parent].at }) })
    for (let from = 0; from < found.length; from += NEWS_NAMES) {
      const some = found.slice(from, from + NEWS_NAMES)
      out.files.push({ folder: at, first: files.length, names: some })
      for (const name of some) files.push([root, path, name])
      names += some.length
      if (names >= NEWS_NAMES) {
        send()
        await pause()
      }
    }
    tell()
  }

  // Its files get new numbers.
  function empty(root) {
    if (root.places.length) out.again.push(root.id)
    root.places = []
    root.from = files.length
  }

  async function show(root, listing) {
    empty(root)
    root.listing = listing
    for (const folder of listing) await add(root, folder)
  }

  const keep = ({ id, name, kind, handle, key, listing }) =>
    storage.put(`folder ${id}`, { id, name, kind, handle, key, listing }).catch((error) =>
      report(`“${name}” is there until you close Bloodline. It could not be kept: ${whyNotStored(error)}.`))

  /** Reads the names again. Those that are known stay visible until then, and stay if nothing changed. */
  async function read(root, top) {
    // Two at once would tell the app the same folder twice.
    const turn = (root.turn = {})
    root.state = STATE.reading
    tell()
    const before = root.listing
    const listing = []
    let count = 0
    try {
      if (!before) {
        empty(root)
        root.listing = listing
      }
      for await (const folder of readFolders(top)) {
        if (root.turn !== turn || !roots.includes(root)) return
        if (files.length + (before ? count : 0) + folder.files.length > MOST_FILES) {
          report(`“${root.name}” has too many files, so the list ends early. Choose a smaller folder.`)
          break
        }
        count += folder.files.length
        listing.push(folder)
        if (!before) await add(root, folder)
      }
    } catch (error) {
      if (root.turn !== turn) return
      if (!before) root.listing = undefined
      if (error.name === 'NotAllowedError') root.state = STATE.ask
      else {
        root.state = STATE.gone
        report(`“${root.name}” was not found. If it is on another drive, connect that and click “Not found” in the list.`)
      }
      return tell()
    }
    if (before && JSON.stringify(before) !== JSON.stringify(listing)) await show(root, listing)
    root.state = STATE.ready
    tell()
    await keep(root)
    if (!count) report(`There are no audio files in “${root.name}”.`)
  }

  async function chooseAgain(root) {
    const found = await pickFiles()
    if (!found?.length) return
    const name = found[0].webkitRelativePath.split('/')[0]
    if (root && root.name !== name) root = undefined
    root ??= roots.find((one) => one.kind === 'files' && one.name === name) ?? begin({ name, kind: 'files' })
    root.files = new Map(found.map((file) => [file.webkitRelativePath, file]))
    await read(root, treeOf(root.files.keys()))
    return root
  }

  function begin(about) {
    // Two pages may choose a folder at the same time.
    const root = { id: 1 + Math.floor(Math.random() * 2 ** 31), places: [], ...about }
    roots.push(root)
    return root
  }

  /** `asked` is true after a click, when the browser may show a question. */
  async function open(root, asked) {
    if (root.kind === 'files') {
      if (asked) return chooseAgain(root)
      root.state = STATE.choose
      return tell()
    }
    if (root.kind === 'companion') {
      if (asked && !companion()?.folders) await connect()
      if (!companion()?.folders) {
        root.state = STATE.connect
        if (asked) report(`Start the Bloodline Companion app to use “${root.name}”.`)
        return tell()
      }
      if (asked && root.state === STATE.choose) return chooseInCompanion(root)
      const paths = []
      try {
        root.state = STATE.reading
        tell()
        await companion().samples(root.key, (some) => some.forEach((path) => paths.push(`${root.name}/${path}`)))
      } catch (error) {
        root.state = error.message === TAKEN_BACK ? STATE.choose : STATE.gone
        if (root.state === STATE.gone) report(`“${root.name}” could not be read: ${error.message}`)
        return tell()
      }
      return read(root, treeOf(paths) ?? treeOf([`${root.name}/`]))
    }
    const wanted = { mode: 'read' }
    let answer = await root.handle.queryPermission(wanted)
    if (answer !== 'granted' && asked) answer = await root.handle.requestPermission(wanted)
    if (answer === 'granted') return read(root, root.handle)
    root.state = STATE.ask
    if (asked) report(`Bloodline has no permission to read “${root.name}”. Click “Allow” to be asked again.`)
    tell()
  }

  /** Resolves to the chosen folder. */
  async function choose() {
    await start()
    if (pickFolder) {
      const handle = await pickFolder()
      if (!handle) return
      let known
      for (const root of roots) if (root.handle && (await root.handle.isSameEntry(handle))) known ??= root
      known ??= begin({ name: handle.name || 'Drive', kind: 'handle', handle })
      await open(known, true)
      return known
    }
    if (!companion()?.folders) return chooseAgain()
    return chooseInCompanion()
  }

  /** With `root`, a folder that was taken back is chosen again. */
  async function chooseInCompanion(root) {
    const text = 'Choose the folder in the window of the Bloodline Companion.'
    inform(text)
    let chosen
    try {
      chosen = await companion().chooseFolder()
    } finally {
      takeBack(text)
    }
    if (!chosen) return
    const known = roots.find((one) => one.key === chosen.id)
    if (!known && root?.name === chosen.name) root.key = chosen.id
    else root = known ?? begin({ name: chosen.name, kind: 'companion', key: chosen.id })
    root.state = STATE.reading
    await open(root, true)
    return root
  }

  /** Shows what was kept, and looks for changes where the browser does not have to ask. */
  function start() {
    return (started ??= (async () => {
      let kept = new Map()
      try {
        kept = await storage.all()
      } catch (error) {
        report(`Your sample folders could not be read: ${error.message}.`)
      }
      if (kept.has('marks')) app.loadMarks(kept.get('marks'))
      for (const [key, about] of kept) {
        if (!key.startsWith('folder ')) continue
        const root = { ...about, listing: undefined, places: [] }
        root.state = { files: STATE.choose, companion: STATE.connect }[root.kind] ?? STATE.ask
        roots.push(root)
        await show(root, about.listing ?? [])
      }
      for (const root of roots) root.looked = open(root, false).catch((error) => report(error.message))
    })())
  }

  async function fileOf([root, folder, name]) {
    if (!roots.includes(root)) throw Error('its folder is no longer in the list')
    if (root.state === STATE.ask) await open(root, true)
    if (root.kind === 'companion') {
      if (!companion()?.folders) throw Error('the Bloodline Companion app is not running')
      try {
        const file = await companion().sample(root.key, folder + name)
        return new File([await file.arrayBuffer()], name)
      } catch (error) {
        // The companion gives no reason for a file, but it does for the folder.
        let reason = error
        await companion()?.samples(root.key, () => {}).catch((why) => (reason = why))
        if (reason.message !== TAKEN_BACK) throw reason
        root.state = STATE.choose
        tell()
        throw Error(`choose the folder “${root.name}” again first`)
      }
    }
    if (root.kind === 'files') {
      const file = root.files?.get(`${root.name}/${folder}${name}`)
      if (!file) throw Error(`choose the folder “${root.name}” again first`)
      return file
    }
    let at = root.handle
    for (const part of folder.split('/').filter(Boolean)) at = await at.getDirectoryHandle(part)
    return (await at.getFileHandle(name)).getFile()
  }

  async function sound(number) {
    if (last.number !== number) {
      const audio = (async () => {
        const place = files[number]
        if (!place) throw Error('it is no longer in the list')
        let file
        try {
          file = await fileOf(place)
        } catch (error) {
          if (error.name === 'NotFoundError') throw Error('it is not there any more. Look for new files in the menu of its folder')
          if (error.name === 'NotAllowedError') throw Error('Bloodline has no permission to read it')
          throw error
        }
        return readSound({ file, kind: 'audio' }, decode)
      })()
      last = { number, audio }
      audio.catch(() => {
        if (last.audio === audio) last = {}
      })
    }
    return last.audio
  }

  /** Tells the app the key in the tags of a file, or finds it in the sound. `wanted()` is false once it is of no use. */
  function tellKey(number, sample, tags, seconds, wanted) {
    // The app already read the name. A conflicting loop tag takes priority even over a confident filename.
    if (tags.key) {
      const { tonic, minor } = tags.key
      const name = factsFromName(files[number][2]).key
      if (!name || (tags.loopBpm && (tonic !== name.tonic || minor !== name.minor))) {
        // Negative runner-up scores mark a root alone (-1) or a loop with a mode (-2). See Model.take_key.
        app.key(number, tonic, minor, 1, minor == null ? -1 : tags.loopBpm ? -2 : 0)
      }
    }
    search = search.then(async () => {
      if (!wanted() || !app.unkeyed(number, seconds)) return
      const { key, runnerUp } = await findKey(sample)
      app.key(number, key?.[0] ?? -1, key?.[1] === 1, key?.[2] ?? 0, runnerUp?.[2] ?? 0)
      // Without a key the sound is still good, and the next time may find it.
    }).catch(() => {})
    return search
  }

  async function strip(number) {
    let peaks = new Uint8Array()
    try {
      const place = files[number]
      if (!place || !AUDIO_NAME.test(place[2])) return
      const [root] = place
      if (root.kind === 'companion' || root.state !== STATE.ready || !roots.includes(root) || number < root.from) return
      // Keep the preview cache for the selected sound. Never put a full track in it while scrolling.
      const file = await fileOf(place)
      if (file.size > 16 * 1024 * 1024) return
      const {sample, tags} = await readSound({ file, kind: 'audio' }, decode)
      peaks = samplePeaks(sample.channels)
      app.heard(number, tags.oneShot ? 0 : tags.bpm ?? 0, sample.channels[0].length / sample.rate)
    } catch {
      // Leave the strip empty. Trying to play the sound still reports the error.
    } finally {
      app.strip(number, peaks)
    }
  }

  return {
    start,
    /** Request 216: a new folder for 0, what is kept for −1, −2 minus the file index for a strip, otherwise the folder with this id again. */
    async open(id) {
      try {
        if (id <= -2) return await strip(-id - 2)
        if (id < 0) return await start()
        if (!id) return await choose()
        const root = roots.find((one) => one.id === id)
        if (root) await open(root, true)
      } catch (error) {
        report(`The folder could not be opened: ${error.message}`)
      }
    },
    async forget(id) {
      const at = roots.findIndex((one) => one.id === id)
      if (at < 0) return
      const [root] = roots.splice(at, 1)
      send()
      await storage.remove(`folder ${id}`)
      if (root.kind === 'companion') await companion()?.forgetFolder?.(root.key).catch(() => {})
    },
    keepMarks: () => storage.put('marks', app.marks()).catch((error) => report(`Your stars could not be kept: ${whyNotStored(error)}.`)),
    /** The audio files in the list, for `similar.js`: `ready` if one can be read now, and `turn` changes when its folder is read again.
     * Those of the companion app come whole, so asking for one only to see whether it has changed is `costly`. */
    async files() {
      await start()
      // Until it is known which folders the browser lets us read. Reading the names again can take longer, and is not needed.
      await Promise.race([Promise.all(roots.map((root) => root.looked)), new Promise((resolve) => setTimeout(resolve, LOOK_MS))])
      // The app must know them all before it hears of one.
      if (timer) send()
      const all = []
      for (let number = 0; number < files.length; number++) {
        const [root, folder, name] = files[number]
        if (number < root.from || !roots.includes(root) || !AUDIO_NAME.test(name)) continue
        const costly = root.kind === 'companion'
        all.push({ number, key: `${costly ? `${root.key}:` : ''}${root.name}/${folder}${name}`, ready: root.state === STATE.ready || root.state === STATE.reading, costly, turn: root.turn })
      }
      return all
    },
    file: (number) => fileOf(files[number]),
    /** The companion app is there now. */
    async connected() {
      if (!started) return
      await started
      for (const root of roots) if (root.kind === 'companion' && root.state === STATE.connect) await open(root, false)
    },
    /** One preset and lazy references to recordings under the same selected root. */
    async instrument(number) {
      const place = files[number]
      const preset = await fileOf(place)
      if (/\.dslibrary$/i.test(preset.name)) return [preset]
      const [root, folder, name] = place
      const chosen = Object.defineProperty(new File([preset], name), 'webkitRelativePath', { value: folder + name })
      const recordings = files.filter(([owner, , file]) => owner === root && AUDIO_NAME.test(file))
      return [chosen, ...recordings.map((item) => ({ name: item[2], webkitRelativePath: item[1] + item[2], getFile: () => fileOf(item) }))]
    },
    /** The recordings of the folder with this id, or with 0 of one that the user chooses now. They are read when `getFile()` is called. */
    async recordings(id) {
      const root = id ? roots.find((one) => one.id === id) : await choose()
      if (id && root && root.state !== STATE.ready) await open(root, true)
      if (root?.state !== STATE.ready) return
      return root.listing.flatMap(({ files }, i) => files.filter((name) => AUDIO_NAME.test(name)).map((name) => {
        const { path } = root.places[i]
        return { webkitRelativePath: `${root.name}/${path}${name}`, getFile: () => fileOf([root, path, name]) }
      }))
    },
    /** What a request of `app_builtin_request` with a `file` asks for: audio with its `bpm`, or made ready for listening. */
    async make({ file, place }) {
      const { sample, tags } = await sound(file)
      const seconds = sample.channels[0].length / sample.rate
      const own = tags.oneShot ? 0 : tags.bpm ?? 0
      await tellKey(file, sample, tags, seconds, () => place || last.number === file)
      const bpm = app.heard(file, own, seconds)
      if (place) return { ...sample, bpm: tags.oneShot ? 0 : own || (await findTempo(sample)) }
      if (seconds > LONGEST_LOOP_S) return sample
      const semitones = app.shift(file)
      const ratio = bpm ? own / bpm : 1
      const most = ratio * 2 ** (semitones / 12)
      if (!(Math.min(ratio, most) >= 0.25 && Math.max(ratio, most) <= 4)) return sample
      const made = Math.abs(ratio - 1) < 0.0005 && !semitones ? sample : await stretch(sample, ratio, semitones)
      if (!bpm) return made
      const beats = (seconds * own) / 60
      const whole = Math.round(beats)
      if (!whole || whole > MOST_BEATS || Math.abs(beats - whole) > 0.05) return made
      // Its first beat falls on the first beat of the song and on every round after that.
      const phase = () => {
        const { position, playing } = playhead()
        return playing ? ((app.beat(position) % whole) * 60) / bpm : 0
      }
      return { ...made, loop: true, phase }
    },
  }
}

/** Peak magnitude in each equal interval, shared by all channels. */
export function samplePeaks(channels) {
  const bins = new Uint8Array(22)
  for (const channel of channels) {
    for (let i = 0; i < bins.length; i++) {
      const end = Math.ceil((i + 1) * channel.length / bins.length)
      let peak = 0
      for (let j = Math.floor(i * channel.length / bins.length); j < end; j++) peak = Math.max(peak, Math.abs(channel[j]))
      bins[i] = Math.max(bins[i], Math.round(Math.min(1, peak) * 255))
    }
  }
  return bins
}
