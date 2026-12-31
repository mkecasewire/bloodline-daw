// Recovery must work even when a wasm module or the canvas no longer does.
import { wording } from './desktop.js'
const messages = {
  page: ['Something went wrong in Bloodline', 'Continue if the controls still work. Otherwise restart Bloodline.'],
  promise: ['A task in Bloodline failed', 'Continue and try the last action again.'],
  worker: ['A background task stopped', 'Continue and try the task again.'],
  app: ['The editor stopped responding', 'Restart Bloodline.'],
  engine: ['The audio engine stopped', 'Press play to start it again.'],
  graphics: ['The graphics connection was lost', 'Restart Bloodline to reconnect the display.'],
  full: [wording('Browser storage is full', 'Storage is full'), wording('Free up space on your device. Keep this site’s data.', 'Free up disk space and try saving again.')],
  denied: [wording('The browser blocked storage', 'Storage is blocked'), wording('Allow this site to store data before you continue editing.', 'Check that Bloodline can write to its data folder before you continue editing.')],
  sound: ['Sound stopped during playback', 'Check your output device, then stop and restart playback.'],
}

const actions = new Set(['open', 'import', 'play', 'stop', 'edit', 'save', 'export', 'record', 'restore', 'undo', 'redo', 'worker'])
const errorTypes = new Set([
  'Error', 'TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'RuntimeError', 'CompileError',
  'QuotaExceededError', 'SecurityError', 'NotAllowedError', 'InvalidStateError', 'DataCloneError', 'AbortError',
])

// A rejection can carry any value, including an object with throwing getters.
function safely(read) {
  try { return read() } catch { return undefined }
}

function classify(kind, error) {
  const type = safely(() => error.name)
  if (type === 'QuotaExceededError') return 'full'
  if (type === 'SecurityError' || type === 'NotAllowedError') return 'denied'
  if (type === 'RuntimeError') {
    if (safely(() => error.stack.includes('engine.wasm'))) return 'engine'
    if (kind === 'page' || kind === 'promise') return 'app'
  }
  return kind
}

/** The name and main version of the browser, from its user agent. */
export function browserName(agent) {
  // The complete user agent can contain device names and custom identifiers.
  if (typeof agent !== 'string') return 'Unknown'
  const browser = agent.match(/\bEdg\/\d{1,4}\b/)?.[0] ?? agent.match(/\b(Firefox|Chrome|Chromium|Version)\/\d{1,4}\b/)?.[0]
  return browser?.replace('Version/', 'Safari/').replace('Edg/', 'Edge/') ?? 'Unknown'
}

/**
 * Install once on startup. project() returns the current app_save Uint8Array.
 * save(bytes) returns true only after storage succeeds. Pass a build hash and
 * rate() in Hz. Hand caught failures to notice(kind, error) and tear down with close().
 */
export function createProblems({
  project, save, build, rate, target = globalThis, present = showProblem, clock = globalThis,
}) {
  const steps = []
  const pending = new Map()
  const watching = new Set()
  let closed = false
  let hide
  let playing = false
  let timer

  function step(action) {
    if (closed || !actions.has(action)) return
    if (steps.length === 20) steps.shift()
    steps.push(action)
  }

  // Never include messages, stacks, filenames, URLs or arbitrary event details.
  function report(kind, error) {
    const type = safely(() => error.name)
    const hz = safely(() => rate())
    return [
      'Bloodline problem report',
      'Error: ' + messages[kind][0] + (errorTypes.has(type) ? ' (' + type + ')' : ''),
      'Build: ' + (typeof build === 'string' && /^[a-f0-9]{7,64}$/i.test(build) ? build : 'Unknown'),
      'Browser: ' + (safely(() => browserName(target.navigator.userAgent)) ?? 'Unknown'),
      'Sample rate: ' + (Number.isFinite(hz) && hz >= 8000 && hz <= 192000 ? Math.round(hz) + ' Hz' : 'Unknown'),
      'Last steps, oldest first:', ...steps,
    ].join('\n')
  }

  function showNext() {
    const first = pending.values().next().value
    if (closed || hide || !first?.status) return
    hide = present(first, () => {
      pending.delete(first.kind)
      hide?.()
      hide = undefined
      showNext()
    })
  }

  async function notice(kind, error) {
    if (closed) return
    if (!Object.hasOwn(messages, kind)) kind = 'page'
    if (pending.has(kind)) return
    const [title, advice] = messages[kind]
    const problem = { kind, title, advice }
    // Reserve the first place before calling back into possibly broken code.
    pending.set(kind, problem)
    problem.report = report(kind, error)
    let bytes
    try {
      const data = await project()
      if (data instanceof Uint8Array && data.length) bytes = data.slice()
      if (bytes && await save(bytes) === true) problem.status = 'saved'
    } catch {
      // Even a second trap must leave the original failure visible.
    }
    if (!problem.status) {
      problem.status = bytes ? 'copy' : 'failed'
      if (bytes) problem.bytes = bytes
    }
    showNext()
  }

  function observe(source, kind) {
    if (closed) return () => {}
    const second = kind === 'worker' ? 'messageerror' : 'unhandledrejection'
    function caught(event) {
      // Otherwise the same exception is dispatched again on the window.
      if (kind === 'worker' && event.type === 'error') event.preventDefault()
      const error = event.type === 'unhandledrejection' ? event.reason : event.error
      const origin = event.type === 'unhandledrejection' ? 'promise' : kind
      notice(classify(origin, error), error)
    }
    source.addEventListener('error', caught)
    source.addEventListener(second, caught)
    function detach() {
      source.removeEventListener('error', caught)
      source.removeEventListener(second, caught)
      watching.delete(detach)
    }
    watching.add(detach)
    return detach
  }

  observe(target, 'page')

  // Use transport reports, not meter levels. A quiet passage is still playing.
  function pulse() {
    if (closed || !playing) return
    clock.clearTimeout(timer)
    timer = clock.setTimeout(() => notice('sound'), 2000)
  }

  return {
    notice,
    step,
    worker: (worker) => observe(worker, 'worker'),
    graphics(device) {
      let active = true
      device.lost.then((info) => {
        if (active && info?.reason !== 'destroyed') notice('graphics')
      })
      return () => { active = false }
    },
    playing(value) {
      if (playing === value) return
      playing = value
      if (playing) pulse()
      else clock.clearTimeout(timer)
    },
    pulse,
    close() {
      closed = true
      clock.clearTimeout(timer)
      for (const detach of watching) detach()
      pending.clear()
      hide?.()
      hide = undefined
    },
  }
}

/**
 * Notices when the page did not get to say goodbye. `lost` is when the song was last known to be stored in a page that
 * ended without `close`, or undefined. Call `open` at the start and after each save.
 */
export function createSession({ storage = () => localStorage, now = Date.now, song = () => 1 } = {}) {
  // Another tab may have another song open.
  const key = () => (song() === 1 ? 'bloodline-open' : `bloodline-open:${song()}`)
  return {
    lost: safely(() => Number(storage().getItem(key()))) || undefined,
    open: () => safely(() => storage().setItem(key(), now())),
    close: () => safely(() => storage().removeItem(key())),
  }
}

// A native modal keeps keyboard focus out of the app even if its renderer has stopped.
function showProblem({ title, advice, status, bytes, report }, dismiss) {
  const dialog = document.createElement('dialog')
  dialog.id = 'bloodline-problem'
  dialog.setAttribute('role', 'alertdialog')
  dialog.setAttribute('aria-labelledby', 'problem-title')
  dialog.setAttribute('aria-describedby', 'problem-advice problem-storage')

  function add(parent, tag, text = '') {
    const node = document.createElement(tag)
    node.textContent = text
    parent.append(node)
    return node
  }
  function button(parent, label, action) {
    const node = add(parent, 'button', label)
    node.type = 'button'
    node.onclick = action
    return node
  }

  add(dialog, 'style', `
    #bloodline-problem { width:min(440px,90vw); max-height:90dvh; box-sizing:border-box; overflow:auto;
      margin:auto; padding:20px; border:1px solid var(--detail-rule); border-top:4px solid var(--red);
      color:var(--text); background:var(--field); font:14px/1.45 system-ui,sans-serif; overflow-wrap:anywhere }
    #bloodline-problem::backdrop { background:#16161666 }
    #bloodline-problem h2 { margin:0; font:600 18px/1.25 system-ui,sans-serif }
    #bloodline-problem p { margin:10px 0 }
    #bloodline-problem details { margin:16px 0; padding:10px 0; border-block:1px solid var(--soft-rule) }
    #bloodline-problem summary { color:var(--link-ink); cursor:pointer }
    #bloodline-problem textarea { display:block; width:100%; box-sizing:border-box; margin:10px 0;
      padding:8px; font:13px/1.4 monospace; resize:vertical; color:var(--text); background:var(--white) }
    #bloodline-problem div { display:flex; flex-wrap:wrap; gap:8px }
    #bloodline-problem button { padding:7px 12px; border:1px solid var(--rule); background:var(--button);
      color:var(--text); font:inherit; cursor:pointer }
    #bloodline-problem button:hover { background:var(--button-hover) }
    #bloodline-problem button[autofocus] { background:var(--on); border-color:var(--on-edge); color:var(--white-ink) }
    #bloodline-problem :focus-visible { outline:2px solid var(--outline); outline-offset:2px }
  `)
  add(dialog, 'h2', title).id = 'problem-title'
  const outcome = {
    saved: 'Bloodline saved your project here.',
    copy: 'Bloodline could not save your changes. Save a JSON copy of the project and keep the original audio files separately.',
    failed: 'Bloodline could not make a copy of your project. Keep this window open. Reloading may lose your latest changes.',
  }
  add(dialog, 'p', outcome[status]).id = 'problem-storage'
  add(dialog, 'p', status === 'saved' ? advice : 'Choose Continue to return to Bloodline without reloading.').id = 'problem-advice'
  if (status === 'copy') {
    button(dialog, 'Save a copy', () => download(bytes, 'application/json', 'Bloodline project.json')).autofocus = true
  }

  const details = add(dialog, 'details')
  add(details, 'summary', 'Read report')
  add(details, 'p', 'This report contains no project data or audio. Nothing is sent automatically.')
  const text = add(details, 'textarea')
  text.setAttribute('aria-label', 'Problem report')
  text.readOnly = true
  text.rows = 7
  text.value = report
  const tools = add(details, 'div')
  button(tools, 'Copy report', async () => {
    try {
      await navigator.clipboard.writeText(report)
      message.textContent = 'Report copied.'
    } catch {
      text.focus()
      text.select()
      message.textContent = 'Copying failed. Use the Copy command on the selected report.'
    }
  })
  button(tools, 'Save report', () => download(report, 'text/plain', 'Bloodline report.txt'))

  const message = add(dialog, 'p')
  message.setAttribute('role', 'status')
  function download(data, type, name) {
    const link = add(dialog, 'a')
    try {
      const url = URL.createObjectURL(new Blob([data], { type }))
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      link.href = url
      link.download = name
      link.click()
      message.textContent = 'Check your downloads for ' + name + '.'
    } catch {
      message.textContent = 'Could not start the download. Keep this window open and check your download settings.'
    } finally {
      link.remove()
    }
  }

  const actions = add(dialog, 'div')
  button(actions, 'Continue', () => dismiss()).autofocus = status !== 'copy'
  button(actions, 'Reload', () => {
    if (status === 'saved' || confirm('Reload and lose any changes that were not saved?')) location.reload()
  })
  dialog.oncancel = (event) => {
    event.preventDefault()
    dismiss()
  }
  const previous = document.activeElement
  document.body.append(dialog)
  dialog.showModal()
  return () => {
    dialog.close()
    dialog.remove()
    if (previous?.isConnected) previous.focus({ preventScroll: true })
  }
}
