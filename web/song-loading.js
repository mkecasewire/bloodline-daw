// Tells the app what an open song still loads, so that Play can wait for it. See "Play waits" in docs/architecture.md.

// Shorter than this, the app starts late but shows nothing.
const SLOW_MS = 500
const LOOK_MS = 100
// Nothing has moved for this long, so the song plays without it. A plugin that does not open is given up sooner, by itself.
const STUCK_MS = 40000

/**
 * `parts(from)` lists what is loading, each as `{ key, name, steps }`: `name` is that of a plugin, and a change of `steps` says
 * that it gets on. `from` is where Play would start, in seconds. `tell(left, total, slow, name)` passes it on and returns that
 * place. `recordings()` lists those that the engine still gets, `{ coming, gone }`, also those that Play does not wait for, and
 * `mark(coming, gone)` passes that on for their clips. `report(text)` tells the person what is given up. `later` is `setTimeout`, and `now` the time in milliseconds.
 */
export function createSongLoading({ parts, tell, recordings = () => ({ coming: [], gone: [] }), mark: show = () => {}, report, later = setTimeout, now = () => performance.now() }) {
  // All that was loading since the last time that nothing was.
  const seen = new Set()
  // What was given up, for as long as it is still there.
  let stuck = new Set()
  let from = 0
  let since = 0
  let moved = 0
  let mark = ''
  let told = ''
  let looking = false
  // Since when recordings are coming, and what their clips were told last.
  let coming
  let marked = '[[],[]]'

  /** Tells the clips, and whether more is to come. */
  function checkRecordings() {
    const list = recordings()
    if (!list.coming.length) coming = undefined
    else coming ??= now()
    const slow = coming !== undefined && now() - coming >= SLOW_MS
    const news = [slow ? list.coming : [], list.gone]
    const text = JSON.stringify(news)
    if (text !== marked) {
      marked = text
      show(...news)
    }
    return coming !== undefined
  }

  function check() {
    const more = checkRecordings()
    const all = parts(from, seen.size > 0)
    stuck = new Set(all.map(({ key }) => key).filter((key) => stuck.has(key)))
    let left = all.filter(({ key }) => !stuck.has(key))
    if (left.length && !seen.size) since = now()
    const news = left.map(({ key, steps = 0 }) => `${key} ${steps}`).join()
    if (news !== mark) moved = now()
    mark = news
    if (left.length && now() - moved >= STUCK_MS) {
      for (const { key } of left) stuck.add(key)
      const names = [...new Set(left.map(({ name }) => name).filter(Boolean))]
      report(`${names.join(' and ') || 'A recording'} takes too long to load, so the song plays without it for now.`)
      left = []
    }
    for (const { key } of left) seen.add(key)
    if (!left.length) seen.clear()
    const slow = left.length > 0 && now() - since >= SLOW_MS
    const name = left.find((part) => part.name)?.name ?? ''
    const text = JSON.stringify([left.length, seen.size, slow, name])
    if (text !== told) {
      told = text
      from = tell(left.length, seen.size, slow, name)
    }
    if (!all.length && !more || looking) return
    looking = true
    later(() => {
      looking = false
      check()
    }, LOOK_MS)
  }

  return {
    /** Call it when something may have begun to load. After that it looks by itself. */
    check,
    /** Another song takes the place of this one. */
    forget() {
      seen.clear()
      stuck.clear()
      told = marked = ''
      coming = undefined
      from = 0
    },
  }
}
