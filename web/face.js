import { dripFront } from './face-drip.js'

// A floating frame and a separate window share the same controls, clock and app.
const floating = parent !== window
const owner = floating ? parent : opener
const link = owner?.faceLink
const find = selector => document.querySelector(selector)

function stopped(text = 'The song that this instrument belongs to is closed.') {
  document.title = 'Instrument closed'
  const message = document.createElement('p')
  message.id = 'stopped'
  message.textContent = text
  document.body.replaceChildren(message)
}

async function startFace() {
  const clock = owner.performance
  Object.defineProperty(performance, 'now', { value: () => clock.now() })
  Object.assign(document.documentElement.dataset, owner.document.documentElement.dataset)
  const surface = find('#surface'), keys = find('#keys'), holder = find('#holder')
  function fit() {
    const { width, height } = link.size
    keys.hidden = link.hidden
    find('#keyboard').setAttribute('aria-pressed', !link.hidden)
    const h = innerHeight - (keys.hidden ? 36 : 100)
    const scale = Math.max(0.1, Math.min(innerWidth / width, h / height))
    holder.style.height = h + 'px'
    surface.style.width = width + 'px'
    surface.style.height = height + 'px'
    surface.style.left = (innerWidth - width * scale) / 2 + 'px'
    surface.style.top = (h - height * scale) / 2 + 'px'
    document.documentElement.style.setProperty('--size', scale)
  }

  let lit = 0n
  const notes = new Map()
  for (let pitch = 36, white = 0; pitch <= 84; pitch++) {
    const black = [1, 3, 6, 8, 10].includes(pitch % 12)
    const key = document.createElement('button')
    const name = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][pitch % 12] + (Math.floor(pitch / 12) - 1)
    key.setAttribute('aria-label', name)
    key.dataset.pitch = pitch
    key.style.left = (white - (black ? 0.32 : 0)) * 100 / 29 + '%'
    key.style.width = (black ? 0.64 : 1) * 100 / 29 + '%'
    if (black) key.className = 'black'
    else white++
    if (pitch % 12 === 0) key.textContent = name
    key.onkeydown = e => {
      if ([' ', 'Enter'].includes(e.key) && !e.repeat) { e.preventDefault(); link.play(pitch) }
    }
    key.onkeyup = key.onblur = () => link.play(null)
    notes.set(pitch, key)
    keys.append(key)
  }
  keys.onpointerdown = event => {
    if (event.button || !event.isPrimary) return
    event.preventDefault()
    let last
    const play = e => {
      const pitch = document.elementFromPoint(e.clientX, e.clientY)?.dataset.pitch
      if (pitch === last) return
      last = pitch
      link.play(pitch ? Number(pitch) : null)
    }
    link.drag(keys, event, play, () => link.play(null))
    play(event)
  }
  addEventListener('blur', () => link.play(null))
  const pin = find('#pin')
  pin.setAttribute('aria-pressed', link.pinned)
  pin.onclick = () => { link.pin(); pin.setAttribute('aria-pressed', link.pinned) }
  find('#keyboard').onclick = () => { link.play(null); link.keys(); fit() }
  find('#before').onclick = () => link.action(1)
  find('#after').onclick = () => link.action(2)
  find('#sounds').onclick = () => link.action(0)
  find('#close').onclick = () => link.close()
  find('#detach').textContent = floating ? 'Own window' : 'In the song'
  find('#detach').onclick = () => link.detach()
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (!event.repeat) link.action(3)
  }, true)
  // Before the app's own keys, so that a key that is a note never becomes a shortcut.
  link.listen(window)
  if (floating) {
    find('header').onpointerdown = e => {
      if (!e.button && !e.target.closest('button')) link.move(e.currentTarget, e)
    }
    for (const corner of ['nw', 'ne', 'sw', 'se']) {
      const grip = document.createElement('div')
      grip.className = 'corner'
      grip.style[corner[0] === 'n' ? 'top' : 'bottom'] = 0
      grip.style[corner[1] === 'w' ? 'left' : 'right'] = 0
      grip.style.cursor = corner + '-resize'
      grip.onpointerdown = e => link.move(grip, e, corner)
      document.body.append(grip)
    }
  }
  fit()
  addEventListener('resize', fit)
  const app = link.app
  const { start } = await import('./blood-ui/host.js')
  if (owner.faceLink !== link || link.app !== app) return stopped()
  const front = dripFront(document.getElementById('surface'))
  let ui
  ui = await start({ app, onFrame() { link.onFrame(); front(ui) }, onAppError: link.onAppError })
  if (owner.faceLink !== link || link.app !== app) return ui.close()
  // The struck instruments share the face keyboard's playing and release path.
  surface.addEventListener('pointerdown', event => {
    if (event.button || !event.isPrimary || !app.app_face_bar) return
    const box = surface.getBoundingClientRect()
    const bar = e => app.app_face_bar(ui.handle, (e.clientX - box.left) * link.size.width / box.width,
      (e.clientY - box.top) * link.size.height / box.height)
    let last = bar(event)
    if (!last) return
    event.preventDefault()
    event.stopImmediatePropagation()
    link.play(last)
    link.drag(surface, event, e => {
      const next = bar(e)
      if (next !== last) link.play(next || null)
      last = next
    }, () => link.play(null))
  }, true)
  front(ui)
  link.ready(ui, {
    title(name, sound) {
      document.title = name + ' — ' + sound
      find('strong').textContent = name
      find('#sounds').textContent = sound
      fit()
    },
    keys(bits) {
      if (lit === bits) return
      lit = bits
      for (const [pitch, key] of notes) key.classList.toggle('lit', !!(bits & (1n << BigInt(pitch - 36))))
    },
    note(pitch, on) { notes.get(pitch)?.classList.toggle('down', on) },
    stopped,
  })
  if (!floating) {
    const watch = setInterval(() => {
      if (owner.closed || owner.faceLink !== link) {
        clearInterval(watch)
        ui.close()
        if (!find('#stopped')) stopped()
      }
    }, 500)
  }
}
if (!link) stopped()
else await startFace()
