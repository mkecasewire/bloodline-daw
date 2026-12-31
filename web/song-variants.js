// A variant that is not open lives in the song's history. See store.js for the exchange.
const decode = (bytes) => JSON.parse(new TextDecoder().decode(bytes))

function barAt(beat, meter = 4) {
  if (typeof meter === 'number') return 1 + Math.floor(beat / meter)
  for (const [i, { bar, beats, value = 4 }] of meter.entries()) {
    const length = beats * 4 / value
    const span = ((meter[i + 1]?.bar ?? Infinity) - bar) * length
    if (beat < span) return bar + 1 - (meter[0].one ?? 0) + Math.floor(beat / length)
    beat -= span
  }
}

function index(bytes) {
  const { project, notes = [], samples } = decode(bytes)
  const tracks = new Map(project.tracks.map((track) => [track.id, { track, clips: new Map() }]))
  const sources = new Map([...notes, ...samples].map((source) => [source.id, source]))
  for (const clip of project.clips) {
    const bar = barAt(clip.start, project.beats_per_bar)
    tracks.get(clip.track).clips.set(clip.id, { bar, clip })
  }
  return { tracks, sources }
}

/** Track changes and the starting bars of changed clips, including both ends of a move. */
export function differences(current, other) {
  const { tracks: a, sources: mine } = index(current)
  const { tracks: b, sources: theirs } = index(other)
  // Copies of a clip can all use the same long list of notes.
  const changed = new Map()
  function changedSource(id) {
    if (!changed.has(id)) changed.set(id, JSON.stringify(mine.get(id)) !== JSON.stringify(theirs.get(id)))
    return changed.get(id)
  }
  const lines = []
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const here = a.get(id), there = b.get(id)
    const bars = new Set()
    const left = here?.clips ?? new Map(), right = there?.clips ?? new Map()
    for (const key of new Set([...left.keys(), ...right.keys()])) {
      const x = left.get(key), y = right.get(key)
      if (JSON.stringify(x) === JSON.stringify(y) && !changedSource(x.clip.sample)) continue
      if (x) bars.add(x.bar)
      if (y) bars.add(y.bar)
    }
    const changes = []
    if (!here) changes.push('only there')
    else if (!there) changes.push('only here')
    else if (JSON.stringify(here.track) !== JSON.stringify(there.track)) changes.push('track settings')
    if (bars.size) changes.push(`clips starting in ${bars.size === 1 ? 'bar' : 'bars'} ${[...bars].sort((a, b) => a - b).join(', ')}`)
    if (changes.length) lines.push(`${(there ?? here).track.name} — ${changes.join(', ')}`)
  }
  return lines
}

/** Each inactive variant is a separately recoverable song, even for readers of the first backup format. */
export async function backupSongs(store) {
  const rows = []
  for (const song of await store.songs()) {
    rows.push(song)
    for (const version of await store.backupVariants(song.id)) {
      // Saved song names have room for 200 UTF-8 bytes, of which the variant takes at most 80.
      const name = `${[...song.name].slice(0, 28).join('')} — ${version.name}`
      rows.push({ ...song, ...version, name, id: { song: song.id, version: version.id, name } })
    }
  }
  return rows
}

export function readBackupSong(store, id) {
  return typeof id === 'number' ? store.wholeSong(id) : store.wholeSong(id.song, id.version, id.name)
}

/**
 * Keeps the open song as a variant and gives a new one the length that the app has worked out. Without room for another variant
 * nothing changes.
 */
export async function fitVariant({ store, save, app, inform }) {
  const wanted = app.name()
  if (!wanted) return
  try {
    if (!store.writable()) throw Error('Open the song in a window where you can save changes to try variants.')
    await save()
    const { active, others } = await store.variants()
    const taken = [active, ...others.map(({ name }) => name)]
    let name = wanted
    for (let n = 2; taken.includes(name); n++) name = `${wanted} ${n}`
    await store.tryVariant(name)
    if (!app.finish(true)) throw Error(`The song could not be fitted. “${name}” is still as long as before.`)
    await save()
    inform(`Now working on “${name}”. “${active}” is as it was, under Variants.`)
  } finally {
    app.finish(false)
  }
}

/** A modal keeps the song still through each save and switch. Playback may continue. */
export async function openVariants({ store, save, change, tracks, inform }) {
  if (document.getElementById('variants')) return
  if (!store.writable()) throw Error('Open the song in a window where you can save changes to try variants.')
  const panel = document.createElement('dialog')
  panel.id = 'variants'
  panel.setAttribute('aria-labelledby', 'variants-title')
  panel.innerHTML = `
<style>
#variants { width: min(530px, 90vw); padding: 16px; box-sizing: border-box; color: var(--text); background: var(--field);
  border: 1px solid var(--detail-rule); font: 13px/1.4 system-ui, sans-serif; overflow-wrap: anywhere }
#variants h2 { font-size: 16px; margin: 0 0 12px }
#variants fieldset { border: 0; padding: 0; margin: 0; min-width: 0 }
#variants section, #variants form, #variants footer { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px }
#variants span, #variants input { flex: 1; min-width: 90px }
#variants :is(input,button) { padding: 5px 8px; color: inherit; background: var(--button); font: inherit; border: 1px solid var(--button-edge) }
#variants button { cursor: pointer }
#variants button:hover { background: var(--button-hover) }
#variants ul { max-height: 30dvh; overflow: auto; padding-left: 20px }
#variants footer { justify-content: end }
</style>
<h2 id="variants-title">Song variants</h2>
<fieldset></fieldset>
<p role="status"></p>`
  const body = panel.querySelector('fieldset')
  const status = panel.querySelector('p')
  const close = () => panel.close()
  function add(parent, tag, text, props = {}) {
    const node = Object.assign(document.createElement(tag), { textContent: text }, props)
    parent.append(node)
    return node
  }
  async function run(work) {
    if (body.disabled) return
    body.disabled = true
    status.textContent = 'One moment…'
    try {
      await work()
      status.textContent = ''
    } catch (error) {
      status.textContent = error.message
    } finally {
      body.disabled = false
    }
  }
  const button = (row, text, work) => add(row, 'button', text, { type: 'button', onclick: () => run(work) })
  panel.oncancel = (event) => { if (body.disabled) event.preventDefault() }
  document.body.append(panel)
  panel.showModal()
  const done = new Promise((resolve) => { panel.onclose = () => { panel.remove(); resolve() } })
  await run(async () => {
    await save()
    const { active, others } = await store.variants()
    add(body, 'strong', `Open now — ${active}`)
    const list = document.createElement('ul')
    for (const { id, name } of others) {
      const row = add(body, 'section', '')
      add(row, 'span', name)
      button(row, 'Switch', async () => {
        await change(id)
        close()
        inform(`Now working on “${name}”.`)
      })
      button(row, 'What is different', async () => {
        const lines = differences(await store.project(), await store.readVersion(id))
        list.replaceChildren()
        add(list, 'li', `Compared with “${name}”`)
        for (const line of lines.length ? lines : ['The tracks and clips match.']) add(list, 'li', line)
      })
      button(row, 'Take tracks…', async () => {
        await tracks(id, name)
        close()
      })
    }
    body.append(list)
    if (others.length < 3) {
      const form = add(body, 'form', '')
      const field = add(form, 'input', '', { placeholder: 'New variant name', ariaLabel: 'New variant name', required: true, maxLength: 80 })
      add(form, 'button', 'Try a variant', { type: 'submit' })
      form.onsubmit = (event) => {
        event.preventDefault()
        run(async () => {
          await store.tryVariant(field.value)
          close()
          inform(`Now working on “${field.value.trim()}”.`)
        })
      }
    }
    const footer = add(body, 'footer', '')
    if (others.length) button(footer, 'Keep this one', async () => {
      if (!confirm(`Keep “${active}” and move the other variants to Earlier versions?`)) return
      await store.finishVariants()
      close()
      inform('The other variants are in Earlier versions.')
    })
  })
  button(body.querySelector('footer') ?? body, 'Close', close)
  return done
}
