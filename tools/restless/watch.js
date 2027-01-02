// Runs before the scripts of the page and of an instrument window, and counts what tools/long_use.mjs wants to know: what is still
// there of things that should go again. It holds nothing itself, so what it finds after a garbage collection is held by the app.
(() => {
  const home = top === window ? window : top
  const watch = (home.longUse ??= { kept: {}, pictures: [], blocks: [] })
  // Remembers a thing by kind without keeping it. Always the function of the page: a reference made in a frame would keep the frame.
  const note = (watch.note ??= (kind, thing) => (watch.kept[kind] ??= []).push(new WeakRef(thing)))
  watch.alive ??= () => Object.fromEntries(Object.entries(watch.kept).map(([kind, all]) => {
    const left = (watch.kept[kind] = all.filter((ref) => ref.deref()))
    return [kind, left.length]
  }))
  note('documents', document)

  const create = Document.prototype.createElement
  Document.prototype.createElement = function (...args) {
    const made = create.apply(this, args)
    if (/^(canvas|iframe|video|audio)$/i.test(args[0])) note(String(args[0]).toLowerCase(), made)
    return made
  }
  const wrap = (name) => {
    const Real = window[name]
    if (Real) window[name] = new Proxy(Real, { construct(target, args, self) {
      const made = Reflect.construct(target, args, self)
      note(name, made)
      return made
    } })
  }
  for (const name of ['OffscreenCanvas', 'AudioContext', 'AudioWorkletNode', 'OfflineAudioContext']) wrap(name)
  if (home !== window) return

  // A worker ends with terminate() or by itself, so those that were not ended are counted, not those in memory.
  watch.workers = {}
  const RealWorker = Worker
  window.Worker = class extends RealWorker {
    constructor(url, options) {
      super(url, options)
      this.named = new URL(url, location.href).pathname.split('/').pop()
      watch.workers[this.named] = (watch.workers[this.named] ?? 0) + 1
    }
    terminate() {
      if (this.named) watch.workers[this.named]--
      this.named = ''
      super.terminate()
    }
  }

  watch.urls = new Map()
  const { createObjectURL, revokeObjectURL } = URL
  URL.createObjectURL = (blob) => {
    const url = createObjectURL.call(URL, blob)
    watch.urls.set(url, blob.size ?? 0)
    return url
  }
  URL.revokeObjectURL = (url) => { watch.urls.delete(url); revokeObjectURL.call(URL, url) }

  // Those on the window and the document live as long as the page.
  watch.listeners = {}
  const known = new WeakMap([[window, new Map()], [document, new Map()]])
  const key = (type, options) => type + (options === true || options?.capture ? ' capture' : '')
  const { addEventListener: add, removeEventListener: remove } = EventTarget.prototype
  const change = (type, by) => { watch.listeners[type] = (watch.listeners[type] ?? 0) + by }
  function forget(target, type, listener, options) {
    if (known.get(target)?.get(key(type, options))?.delete(listener)) change(type, -1)
  }
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    const target = this ?? window
    const all = known.get(target)
    if (all && listener) {
      const at = key(type, options)
      if (!all.has(at)) all.set(at, new Set())
      if (!all.get(at).has(listener)) {
        all.get(at).add(listener)
        change(type, 1)
        options?.signal && add.call(options.signal, 'abort', () => forget(target, type, listener, options))
        options?.once && add.call(target, type, () => forget(target, type, listener, options), options)
      }
    }
    return add.call(target, type, listener, options)
  }
  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    forget(this ?? window, type, listener, options)
    return remove.call(this ?? window, type, listener, options)
  }

  /** Times each frame that draws. Called once the app is there. */
  watch.clocks = () => {
    const { app } = robot
    const step = app.step_surface
    let steps = 0
    app.step_surface = (...args) => { steps++; return step(...args) }
    const ask = window.requestAnimationFrame
    window.requestAnimationFrame = (action) => ask.call(window, (now) => {
      const before = steps, start = performance.now()
      try { return action(now) } finally { if (steps > before) watch.pictures.push(performance.now() - start) }
    })
    setInterval(() => window.sessionAudio?.load > 0 && watch.blocks.push(window.sessionAudio.load), 500)
  }
})()
