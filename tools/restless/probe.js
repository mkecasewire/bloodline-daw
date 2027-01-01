// Runs in the page before its own scripts, and looks at the app from inside: what is on the screen, and whether the song is whole.
(() => {
  // The page opens the companion in a hidden frame, which is not the app.
  if (window !== top) return
  const robot = (window.robot = { app: null, handle: 0 })
  const instantiate = WebAssembly.instantiate
  WebAssembly.instantiate = async (...args) => {
    const made = await instantiate(...args)
    // A compiled module gives the instance itself.
    const instance = made.instance ?? made
    if (!instance.exports.app_save) return made
    const app = { ...instance.exports }
    const open = app.open_surface
    app.open_surface = (...size) => {
      const handle = open(...size)
      // Later ones are hidden and work on files.
      robot.handle ||= handle
      return handle
    }
    // What the app's status line says. Work under way ends in "…".
    const notice = app.app_notice
    app.app_notice = (handle, ptr, length) => {
      robot.status = new TextDecoder().decode(new Uint8Array(app.memory.buffer, ptr, length))
      return notice(handle, ptr, length)
    }
    // Recovery can add tracks, replace an empty track or put notes in an existing clip.
    // Observe that exact edit instead of guessing from track names.
    for (const name of ['app_rescue', 'app_rescue_notes', 'app_rescue_added']) {
      const rescue = app[name]
      app[name] = (handle, ...args) => {
        if (handle !== robot.handle || !ready) return rescue(handle, ...args)
        const before = snapshot()
        const ok = rescue(handle, ...args)
        if (ok) {
          if (!recovery || recovery.after !== before) recovery = { before }
          recovery.after = snapshot()
        }
        return ok
      }
    }
    robot.app = app
    return made === instance ? { exports: app } : { module: made.module, instance: { exports: app } }
  }
  // It has no test dialog in Chrome, and would wait for ever.
  delete window.showDirectoryPicker
  // Chrome asks whether to open the companion, and the page gets no keys or clicks until a person answers.
  // The window of an instrument is a frame too, with a page of the app.
  Object.defineProperty(HTMLIFrameElement.prototype, 'src', { set(url) { if (/^[\w-]+\.html$/.test(url)) this.setAttribute('src', url) } })
  // Another page would come to the front, and Chrome then draws nothing of this one.
  window.open = () => null

  // The made-up companion takes the place of the socket in the worker that owns it, which the robot's server
  // delivers as the page takes workers from its own address only. It runs once a step has started it, also after a reload.
  const RealWorker = Worker
  let companion
  window.Worker = class extends RealWorker {
    constructor(url, options) {
      const own = /companion-worker\.js$/.test(url)
      super(own ? '/robot/companion-worker.js' : url, options)
      if (!own) return
      companion = this
      if (sessionStorage.robotCompanion) this.postMessage({ robot: 'on' })
    }
  }
  /** Starts or stops the made-up companion, turns a knob in the windows of its plugins, or has them crash. */
  robot.companion = (act, value) => {
    if (act === 'on') sessionStorage.robotCompanion = 1
    if (act === 'off') sessionStorage.removeItem('robotCompanion')
    companion?.postMessage({ robot: act, value })
  }

  const tools = import(new URL('./wasm.js', location.href))
  tools.catch(() => {})
  const bytes = (handle, pull) => pull(robot.app, Uint8Array, (ptr, length) => robot.app.app_save(handle, ptr, length))
  const read = async (handle = robot.handle) => new TextDecoder().decode(bytes(handle, (await tools).pull))

  /** The buttons and fields that can be used, and those alone of a dialog that blocks the rest. */
  robot.controls = () => {
    const modal = document.querySelector('dialog:modal')
    return [...(modal ?? document).querySelectorAll('button, input:not([type=file]), summary, textarea, select')].flatMap((e) => {
      const { x, y, width: w, height: h } = e.getBoundingClientRect()
      const hidden = w < 2 || h < 2 || x < 0 || y < 0 || x + w > innerWidth + 1 || y + h > innerHeight + 1
      if (hidden || e.disabled || e.ariaDisabled === 'true' || e.closest('[inert]') || !e.checkVisibility()) return []
      return [{ name: (e.ariaLabel || e.labels?.[0]?.firstChild?.textContent || e.labels?.[0]?.textContent || e.textContent).trim().slice(0, 80), select: e.matches('select'), field: e.matches('input:not([type=checkbox]), textarea'), x, y, w, h }]
    })
  }

  robot.modal = () => !!document.querySelector('dialog:modal')

  /** What tells at once that something went wrong, and where the clips are drawn. */
  robot.look = () => ({
    ready: !!robot.handle,
    dialog: document.querySelector('#bloodline-problem h2')?.textContent ?? '',
    report: document.querySelector('#bloodline-problem textarea')?.value ?? '',
    notice: document.querySelector('#error')?.textContent ?? '',
    focus: document.activeElement?.ariaLabel ?? '',
    status: robot.status ?? '',
    busy: !!robot.status?.endsWith('…'),
    revision: robot.handle ? String(robot.app.app_revision(robot.handle)) : '',
    view: robot.handle ? [0, 1, 2].map((field) => robot.app.app_view(robot.handle, field)) : [],
  })

  // Work that ends just before the page goes belongs to the song that is left behind.
  let ready
  tools.then((all) => { ready = all }, () => {})
  addEventListener('pagehide', () => {
    try {
      sessionStorage.robotLeft = new TextDecoder().decode(bytes(robot.handle, ready.pull))
    } catch {
      // A song can be too large to remember here.
      sessionStorage.removeItem('robotLeft')
    }
  })
  /** The song at the end of the page before this one, or null. */
  robot.left = () => {
    const left = sessionStorage.robotLeft
    sessionStorage.removeItem('robotLeft')
    return left ? JSON.parse(left) : null
  }

  robot.song = async () => JSON.parse(await read())

  let recovery
  const snapshot = () => {
    const { project, notes } = JSON.parse(new TextDecoder().decode(bytes(robot.handle, ready.pull)))
    return JSON.stringify({ project, notes })
  }
  // Only the reload comparison may discount recovery. Later steps use the whole song.
  robot.reloaded = () => {
    const current = snapshot()
    return JSON.parse(recovery?.after === current ? recovery.before : current)
  }

  /** The song in the browser's storage, or null. */
  robot.stored = () => new Promise((resolve, reject) => {
    const request = indexedDB.open('bloodline')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const get = db.transaction('project').objectStore('project').get('current')
      get.onsuccess = () => resolve(get.result ? JSON.parse(new TextDecoder().decode(get.result)) : null)
      get.onerror = () => reject(get.error)
      db.close()
    }
  })

  /** Opens what would be saved now, and plays its plan on an engine of its own. Returns what is wrong, or ''. */
  robot.inspect = async () => {
    const { lend, pull, planSamples } = await tools
    const { app } = robot
    const saved = bytes(robot.handle, pull)
    const text = new TextDecoder().decode(saved)
    const other = app.open_surface(1, 1, 0)
    try {
      if (!lend(app, [saved], (ptr, length) => app.app_load(other, ptr, length))) return 'The saved song does not open again'
      const again = await read(other)
      if (again !== text) return 'The song changes by being saved and opened' + robot.difference(JSON.parse(text), JSON.parse(again))
    } finally {
      app.close_surface(other)
    }
    const { Engine } = await import(new URL('./engine.js', location.href))
    robot.wasm ??= fetch('./engine.wasm').then((answer) => WebAssembly.compileStreaming(answer))
    const engine = new Engine(await robot.wasm, 48000)
    try {
      const plan = pull(app, Float64Array, (ptr, length) => app.app_plan(robot.handle, 0, ptr, length))
      const about = new Map(JSON.parse(text).samples.map((sample) => [sample.id, sample]))
      for (const id of planSamples(plan)) {
        // Two seconds of a tone stand for the recording.
        const { channels = 1, frames = 96000 } = about.get(id) ?? {}
        const length = Math.min(frames, 96000)
        engine.begin(id, channels, length)
        for (let at = 0; at < length; at += 16384) {
          const part = Float32Array.from({ length: Math.min(16384, length - at) }, (_, i) => 0.5 * Math.sin((at + i) * 0.05))
          engine.write(id, at, Array(channels).fill(part))
        }
      }
      const { usesFamilies } = await import(new URL('./families.js', location.href))
      if (usesFamilies(plan)) {
        robot.families ??= fetch('./families.wasm').then((answer) => WebAssembly.compileStreaming(answer))
        engine.join(await robot.families)
      }
      const code = engine.plan(plan)
      if (code) return 'The engine refuses the song with code ' + code
      for (const from of [0, plan[5]]) {
        engine.x.bl_play(engine.handle, from)
        for (let i = 0; i < 60; i++) {
          engine.render(1024)
          for (const side of [engine.left, engine.right]) if (!side.every(Number.isFinite)) return 'The sound is not finite'
        }
      }
      return ''
    } finally {
      engine.x.bl_close(engine.handle)
    }
  }

  /** The first place where two songs differ, as text. */
  robot.difference = (a, b, path = '') => {
    if (Object.is(a, b)) return ''
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return ` at ${path}: ${JSON.stringify(a)?.slice(0, 60)} became ${JSON.stringify(b)?.slice(0, 60)}`
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const found = robot.difference(a[key], b[key], path ? `${path}.${key}` : key)
      if (found) return found
    }
    return ''
  }
})()
