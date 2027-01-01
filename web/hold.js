// While another song takes the place of the open one, nothing can be changed: it would be missing in the song that comes.

// Replaying Ctrl+O after a long save can outlive the key's permission to open a picker.
// click() fails silently in that case. showPicker() reports the refusal where available.
export function chooseProject(picker, offer, activation = globalThis.navigator?.userActivation) {
  if (activation?.isActive !== false) {
    if (!picker.showPicker) return picker.click()
    try { return picker.showPicker() }
    catch (error) { if (error.name !== 'NotAllowedError') throw error }
  }
  offer('Choose file…', () => picker.click())
}

/** `enqueue` runs jobs one after another, `page` is the document, and `leave` asks before something is lost: false keeps the open song. */
export function createHold({ enqueue, page = globalThis.document, leave = () => true }) {
  // The last one with a title is the one that shows.
  const holds = []
  let card, title, detail, button
  const commands = []
  let changed = false
  function defer(run) {
    if (!card?.open) return false
    commands.push(run)
    return true
  }
  const shown = () => holds.findLast((x) => x.title)

  function build() {
    card = page.createElement('dialog')
    card.id = 'hold'
    // Has the keyboard instead of Cancel, which the Enter that chose a command would press.
    card.autofocus = true
    card.tabIndex = -1
    const wheel = page.createElement('div')
    wheel.className = 'wheel'
    const text = page.createElement('p')
    title = page.createElement('strong')
    title.setAttribute('role', 'status')
    detail = page.createElement('span')
    text.append(title, detail)
    button = page.createElement('button')
    button.type = 'button'
    button.textContent = 'Cancel'
    button.onclick = () => shown()?.stop?.()
    card.append(wheel, text, button)
    card.oncancel = (event) => {
      event.preventDefault()
      shown()?.stop?.()
    }
    // Some browsers close a dialog at the second Escape, whatever the page says.
    card.onclose = show
    page.body.append(card)
  }

  function show() {
    const top = shown()
    if (!top) return void (card?.open && card.close())
    if (!card) build()
    if (title.textContent !== top.title) title.textContent = top.title
    detail.textContent = ''
    button.hidden = !top.stop
    if (!card.open) card.showModal()
  }

  /**
   * Lets nobody change the song until the returned function is called. With `stop` there is a Cancel, which calls it. Without a
   * title no card shows, for a panel of the page that covers the song already.
   */
  function start(title, stop) {
    const one = { title, stop }
    holds.push(one)
    show()
    return () => {
      const at = holds.indexOf(one)
      if (at < 0) return
      holds.splice(at, 1)
      show()
      if (holds.length) return
      // A cancelled or failed switch must never apply the new song's commands to the old one.
      const pending = commands.splice(0)
      const play = changed
      changed = false
      if (play) for (const run of pending) {
        if (holds.length) break
        run()
      }
    }
  }

  return {
    active: () => holds.length > 0,
    start,
    defer,
    changed() { changed = true },
    // Leave Escape and the Cancel button to the dialog. Only command keys reach here.
    shortcut(event, run) {
      if (!card?.open || event.key === 'Escape' || event.key === 'Tab') return false
      // Focus can still be on the outgoing surface when the modal takes over.
      // Keep those keys too, but leave a second dialog's shortcuts to it.
      const dialog = event.target?.closest?.('dialog[open]')
      if (dialog && dialog !== card) return false
      if (event.target === button && (event.key === ' ' || event.key === 'Enter')) return false
      if (!event.repeat) defer(run)
      event.preventDefault()
      event.stopImmediatePropagation()
      return true
    },
    /** Says what is being done, below the title. */
    tell(text) {
      if (card?.open && text !== title.textContent) detail.textContent = text
    },
    /**
     * Queues a job that ends in another song, and holds the open one from now until then. After Cancel the song is free at once, and
     * the job does not begin, or finds that `wanted()` is false and has to end without another song. `stop` ends it sooner. It is also
     * called when `leave` keeps the open song.
     */
    replace(title, job, stop) {
      if (!leave()) return void stop?.()
      let wanted = true
      const end = start(title, () => {
        wanted = false
        end()
        stop?.()
      })
      enqueue(async () => {
        try {
          if (wanted) await job(() => wanted)
        } finally {
          end()
        }
      })
    },
  }
}
