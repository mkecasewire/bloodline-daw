// What is marked "Listen first", kept in this browser for each song and never in its file. It has a place of its own in localStorage, not one
// in the settings: another tab writes those whole, and would put back what it knew. See "The second output" in docs/architecture.md.

import { withoutTracks } from './wasm.js'

/** Keep the song's mute and solo decisions, even when including the second output. */
export function exportMix(plan, marks, include = false) {
  return include || !marks.length ? plan : withoutTracks(plan, marks)
}

/** The same choice as Export in the browser's own dialogs. Names are plain text. */
export function showOmissions(box, omissions) {
  const tick = document.createElement('input')
  tick.type = 'checkbox'
  if (omissions?.marked) {
    const label = document.createElement('label')
    const line = document.createElement('div')
    const explain = () => {
      line.textContent = (tick.checked ? 'Included despite Listen first: ' : 'Left out, because they are marked Listen first: ') + omissions.marked
    }
    explain()
    tick.addEventListener('change', explain)
    label.append(tick, ' Include them')
    box.append(line, label)
  }
  for (const text of omissions?.others ?? []) {
    const line = document.createElement('div')
    line.textContent = text
    box.append(line)
  }
  return tick
}

const KEY = 'bloodline.listen-first:'
const MOST = 65536

const isId = (id) => Number.isInteger(id) && id > 0 && id < 2 ** 32

const UNREADABLE = 'It could not be read which tracks are marked “Listen first”, so Bloodline does not start by itself when another device does. Check the marks and the second output, then press Play.'
const UNKEPT = 'The marks “Listen first” could not be stored. They last until you restart Bloodline: mark the tracks again after that.'

/**
 * `song()` is the number of the open song, undefined if the browser stores none. `app` has `marks()`, the ids that a person marked,
 * and `use(ids)`, which gives them back and is false if it cannot. `trouble(text)` shows a message until it gets an empty text.
 */
export function createListenFirst({ song, app, settings, trouble, storage = () => localStorage }) {
  let unsure = false

  // The marks and the second output they were made for, or null if there may be some that cannot be read.
  function read(id) {
    if (id === undefined) return { marks: [] }
    try {
      const text = storage().getItem(KEY + id)
      if (text === null) return { marks: [] }
      const kept = JSON.parse(text)
      return Array.isArray(kept?.marks) && kept.marks.length <= MOST && kept.marks.every(isId) ? kept : null
    } catch {
      return null
    }
  }

  function write(id, kept) {
    if (id === undefined) return !kept.marks.length
    try {
      if (kept.marks.length) storage().setItem(KEY + id, JSON.stringify(kept))
      else storage().removeItem(KEY + id)
      return true
    } catch {
      return false
    }
  }

  function keep() {
    unsure = false
    const kept = write(song(), { marks: app.marks(), second: settings.get('second') ?? undefined })
    trouble(kept ? '' : UNKEPT)
  }

  return {
    /** Gives the app the marks of the song that was just opened. Call it before the engine gets its plan, which brings them along. */
    open() {
      const kept = read(song())
      unsure = !kept || !app.use(kept.marks)
      trouble(unsure ? UNREADABLE : '')
      // The settings were lost, not changed. Without this the marked tracks would play in Main.
      if (kept?.marks.length && kept.second && settings.get('second') === undefined) settings.set('second', kept.second)
    },

    /** Stores the marks after a person changed them or the second output. */
    keep,

    /** A person starts the song. What was unreadable is over then: the marks are those in sight. */
    started() {
      if (unsure) keep()
    },

    /** Whether the song may start without a person, as when it follows another device. */
    mayStart: () => !unsure,

    /** For an album, each song has its own marks, including groups for the hidden app to expand. */
    forExport(id) {
      if (!settings.get('second')) return []
      if (id === song()) return app.marks()
      const kept = read(id)
      if (!kept) throw Error(UNREADABLE)
      return kept.marks
    },

    copy: (from, to) => write(to, read(from) ?? { marks: [] }),
    remove: (id) => write(id, { marks: [] }),
  }
}
