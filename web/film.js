// The window with the song's video. The project knows its name and place, the browser keeps the file if there is room.
import { createVideo, extractAudio } from './video.js'

const LEAST = 200
const EDGE = 40
const STEP = 16
const KEY = 'film'

const markup = `
  <header>
    <button type="button" data-move aria-label="Move the video"></button>
    <button type="button" data-close aria-label="Close the video">✕</button>
  </header>
  <video tabindex="-1" aria-label="Video"></video>
  <p data-missing hidden><span></span> <button type="button" data-choose>Choose the file…</button></p>
  <footer>
    <label>Starts at <input data-start size="8" aria-label="Where the video starts" spellcheck="false"></label>
    <button type="button" data-here title="Starts the video at the start marker">At the marker</button>
    <button type="button" data-sound title="Puts the sound of the video on a new track">Sound on a track</button>
    <button type="button" data-remove title="Takes the video out of the song">Remove</button>
  </footer>
  <button type="button" data-size aria-label="Resize the video"></button>`

/** Whether this browser shows pictures from a file. Some hold only sound, or a format that it does not know. */
export function canShow(file, { element = document.createElement('video'), wait = 10_000 } = {}) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const end = (answer) => {
      clearTimeout(timer)
      element.onloadedmetadata = element.onerror = null
      element.removeAttribute('src')
      URL.revokeObjectURL(url)
      resolve(answer)
    }
    const timer = setTimeout(end, wait, false)
    element.preload = 'metadata'
    element.muted = true
    element.onloadedmetadata = () => end(element.videoWidth > 0)
    element.onerror = () => end(false)
    element.src = url
  })
}

/** Keeps a window of this width and height reachable inside the page. */
export function fitWindow({ x, y, w }, h, page) {
  const wide = Math.max(LEAST, Math.min(w, page.width - 2 * STEP))
  return {
    x: Math.max(EDGE - wide, Math.min(x, page.width - EDGE)),
    y: Math.max(0, Math.min(y, page.height - Math.min(EDGE, h))),
    w: wide,
  }
}

// How many videos keep their frame rate.
const RATES = 50

/** Keeps the frame rate of each video in this browser. `set` gives it to the app. The result hears the video and rate that show. */
export function rememberRate(settings, set) {
  let key = ''
  return (now, fps) => {
    const kept = settings.get('filmRates') ?? []
    if (now !== key) {
      key = now
      const own = kept.find(([name]) => name === now)?.[1] ?? 24
      if (now && own !== fps) set(own)
    } else if (now && fps !== (kept.find(([name]) => name === now)?.[1] ?? 24)) {
      settings.set('filmRates', [[now, fps], ...kept.filter(([name]) => name !== now)].slice(0, RATES))
    }
  }
}

/**
 * Puts the sound of a video on a track and says whether the song had it already. Then that one is used and no second is listed.
 * `add(name, sample)` takes it into the song, `twin(id, sample)` finds the same sound there, `drop(id)` takes it out again and
 * `keep(id, sample)` stores it. `place(id)` makes the track.
 */
export async function importSound({ add, twin, drop, keep }, name, sample, place) {
  const id = await add(name, sample)
  const like = await twin(id, sample)
  const placed = place(like ?? id)
  if (like || !placed) drop(id)
  if (!placed) throw Error('There is no room for the sound of the video in the project')
  if (!like) await keep(id, sample)
  return !!like
}

/**
 * `app` has the functions for the video of the project: `read()` gives `{ name, size, at, place }` or null, `put(name,
 * size)`, `start(place)`, `sound(sample)` and `rate(fps)` change it. `importSound(name, sample, place)` hands audio to the project
 * and says whether the song had it already.
 */
export function createFilm({ app, files, settings, enqueue, importSound, report, status, onDone, onFile = () => {}, shows = canShow, decode = extractAudio, makePlayer = createVideo }) {
  let film = null
  let key = ''
  let file = null
  // The file in the player, which has none while the window is closed.
  let exporting = false
  let covers = false
  let shown = null
  let parts = null
  // Below the strip with its pictures.
  let place = { x: innerWidth - 640, y: 150, w: 360, ...settings.get(KEY)?.place }
  let closed = settings.get(KEY)?.closed ?? ''
  let last = { position: 0, playing: false, at: 0 }

  const rated = rememberRate(settings, (fps) => app.rate(fps))
  const keyOf = ({ name, size }) => `${name}/${size}`
  const remember = () => settings.set(KEY, { place, closed })

  function build() {
    const box = document.createElement('section')
    box.id = 'film'
    box.setAttribute('aria-label', 'Video')
    box.innerHTML = markup
    // Before the window of an instrument, which decides what lies in front of it.
    document.body.insertBefore(box, document.getElementById('face'))
    const get = (name) => box.querySelector(name)
    const element = get('video')
    parts = {
      box, element, title: get('[data-move]'), missing: get('[data-missing]'), start: get('[data-start]'), sound: get('[data-sound]'),
      player: makePlayer({ element, onProblem: report }),
    }
    const press = (name, act) => get(name).addEventListener('click', () => {
      act()
      if (name !== '[data-choose]') onDone()
    })
    press('[data-close]', close)
    press('[data-choose]', choose)
    press('[data-here]', () => move(''))
    press('[data-sound]', () => enqueue(addSound))
    press('[data-remove]', () => app.put('', 0))
    parts.start.addEventListener('change', () => {
      if (!move(parts.start.value.trim() || '-')) report('Type the place as bar, beat and sixteenth, such as 5.1.1.')
    })
    parts.start.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') parts.start.value = film.place
      if (event.key === 'Enter' || event.key === 'Escape') onDone()
    })
    grip(parts.title, (dx, dy, from) => ({ ...from, x: from.x + dx, y: from.y + dy }))
    grip(get('[data-size]'), (dx, dy, from) => ({ ...from, w: from.w + dx }))
    element.addEventListener('loadedmetadata', lay)
    addEventListener('resize', lay)
  }

  /** Drags the window with the pointer, or with the arrow keys. */
  function grip(handle, change) {
    handle.addEventListener('pointerdown', (event) => {
      if (event.button) return
      handle.setPointerCapture(event.pointerId)
      const from = place
      const drag = (now) => {
        place = change(now.clientX - event.clientX, now.clientY - event.clientY, from)
        lay()
      }
      handle.addEventListener('pointermove', drag)
      const end = () => {
        handle.removeEventListener('pointermove', drag)
        remember()
        onDone()
      }
      handle.addEventListener('lostpointercapture', end, { once: true })
    })
    handle.addEventListener('keydown', (event) => {
      const way = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[event.key]
      if (!way) return
      event.preventDefault()
      place = change(...way, place)
      lay()
      remember()
    })
  }

  function lay() {
    if (!parts || parts.box.hidden) return
    place = fitWindow(place, parts.box.offsetHeight, { width: innerWidth, height: innerHeight })
    Object.assign(parts.box.style, { left: `${place.x}px`, top: `${place.y}px`, width: `${place.w}px` })
  }

  function move(text) {
    const moved = app.start(text)
    changed()
    parts.start.value = film?.place ?? ''
    return moved
  }

  function choose() {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'video/*' })
    input.onchange = () => {
      const [chosen] = input.files
      if (chosen) enqueue(async () => {
        if (!(await open(chosen))) report(`Bloodline cannot show “${chosen.name}”. Try an MP4 or WebM file.`)
      })
    }
    input.click()
  }

  function close() {
    closed = key
    remember()
    draw()
  }

  function draw() {
    const visible = !!film && closed !== key
    if (!visible && !parts) return
    if (!parts) build()
    const { box, element, title, missing, start, sound, player } = parts
    box.hidden = !visible || exporting || covers
    const wanted = visible ? file : null
    if (wanted !== shown) {
      shown = wanted
      if (wanted) {
        player.open(wanted)
        player.follow(last)
      } else player.close()
    }
    if (!visible) return
    title.textContent = film.name
    element.hidden = !file
    sound.disabled = !file
    missing.hidden = !!file
    missing.firstElementChild.textContent = `This song has the video “${film.name}”, but its file is not here.`
    if (document.activeElement !== start) start.value = film.place
    player.setOffset(film.at)
    lay()
  }

  /** The project may have another video, or the same in another place. */
  function changed() {
    film = app.read()
    const now = film ? keyOf(film) : ''
    if (now !== key) {
      key = now
      file = null
      if (key) files.get(key).then((found) => {
        if (key !== now || file || !found) return
        file = found
        draw()
        onFile()
      })
    }
    draw()
  }

  /** Makes a file the video of the song. False if the browser cannot show it. */
  async function open(chosen) {
    if (!(await shows(chosen))) return false
    // The project may shorten a long name, and changes nothing if it already has this video.
    app.put(chosen.name, chosen.size)
    if (app.read()?.size !== chosen.size) throw Error(`“${chosen.name}” could not be added to the song. Stop recording and try again`)
    changed()
    file = chosen
    onFile()
    closed = ''
    remember()
    draw()
    if (!(await files.put(key, chosen))) {
      status(`There is no room to keep “${chosen.name}” here. The song will ask for it after a reload.`)
    }
    return true
  }

  async function addSound() {
    if (!file) return
    const { name } = film
    status('Reading the sound of the video…')
    let shared
    try {
      shared = await importSound(name.replace(/\.[^.]+$/, '') || name, await decode(file), app.sound)
    } finally {
      status(shared ? 'The song already had the sound of this video, so it takes no more space.' : '')
    }
  }

  return {
    open, changed,
    // Keep the player and the user’s window preference intact during export.
    exporting(on) {
      exporting = on
      draw()
    },
    /** Whether the window would lie over the preferences. It waits until they are closed. */
    covers(now) {
      if (now === covers) return
      covers = now
      draw()
    },
    /** The file of the video, once it is there, and where the song has it, in seconds. */
    file: () => file,
    at: () => film?.at ?? 0,
    /** The frame rate that the app shows. */
    rate: (fps) => rated(key, fps),
    /** The command: shows or hides the window, or asks for a video. */
    toggle() {
      if (!film) return choose()
      if (closed !== key) return close()
      closed = ''
      remember()
      draw()
    },
    /** `delay()` is how many seconds late the sound is heard. It is asked only for a video in view, as Firefox can hang on it. */
    follow(report, delay) {
      last = report
      if (!shown) return
      last.at += delay() * 1000
      parts.player.follow(last)
    },
  }
}
