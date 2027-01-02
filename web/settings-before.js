// The way back after bringing in a file of settings. What a file is about to change is stored first, in a database of its own.
// See "A file of settings" in docs/architecture.md.
import { createControls } from './controls.js'
import { explain } from './own-templates.js'
import { bringSettings, clean, collectSettings, controllers, crcOf, favourites, GROOVES, KEY_NAMES, PARTS, same, saved, tells, whole } from './settings-file.js'

const FORMAT = 1
// Where the lists that a file adds to are stored.
const LISTS = { grooves: GROOVES, keyNames: KEY_NAMES }
// What the app has while a setting was never chosen.
const UNSET = {
  shortcuts: '', theme: 'light', ownTheme: '', trackColours: 'usual', size: 100, motion: 'computer', language: 0, notes: 1, sounds: '{"stars":[],"used":[]}',
  pluginTags: { entries: [], recent: [] }, clicks: { level: 0, sound: 0, parts: 1, time: 0 }, midiFingers: 0, loudGuard: true,
}
const quoted = (names) => names.map((name) => `“${name}”`).join(', ')
/** A time as the texts name it. */
export const timeOf = (time) => new Date(time).toLocaleString([], { dateStyle: 'long', timeStyle: 'short' })
/** The day of a time, as a heading over what was made on it. */
export function dayOf(time, now = Date.now()) {
  const [day, today] = [time, now].map((t) => new Date(t).toLocaleDateString())
  return day === today ? `Today, ${day}` : day
}

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('bloodline-settings-before', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('copies', { autoIncrement: true })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** The storage of the copies, each under a number that grows. A change is done once it is on the disk. */
export function openBeforeStore() {
  async function run(mode, work) {
    const db = await database()
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('copies', mode, { durability: mode === 'readwrite' ? 'strict' : 'default' })
        const request = work(tx.objectStore('copies'))
        tx.oncomplete = () => resolve(request.result)
        tx.onabort = () => reject(tx.error ?? Error('the operation stopped'))
      })
    } finally {
      db.close()
    }
  }
  return {
    add: (copy) => run('readwrite', (copies) => copies.add(copy)),
    put: (id, copy) => run('readwrite', (copies) => copies.put(copy, id)),
    remove: (id) => run('readwrite', (copies) => copies.delete(id)),
    get: (id) => run('readonly', (copies) => copies.get(id)),
    ids: () => run('readonly', (copies) => copies.getAllKeys()),
  }
}

/** What a file with `parts` is about to change, as it is stored now. A setting that is not there yet is not in the copy either. */
function copyOf(parts, { settings, storage }, now) {
  const values = ({ id, values: brought }) => {
    if (LISTS[id]) return { was: listNow(storage, id), brought: brought[id] }
    const keys = Object.keys(PARTS.find((part) => part.id === id).values)
    return Object.fromEntries(keys.filter((key) => settings.get(key) !== undefined).map((key) => [key, settings.get(key)]))
  }
  return structuredClone({ format: FORMAT, made: now, parts: parts.map((part) => ({ id: part.id, values: values(part) })), templates: [], sounds: [] })
}

// These two are stored in another form than they have in a file.
const STORED = {
  sounds(text) {
    try {
      return typeof text === 'string' && favourites(JSON.parse(text), Number.MAX_SAFE_INTEGER) ? text : undefined
    } catch {
      return undefined
    }
  },
  controllers(value, lost) {
    if (!Array.isArray(value?.assignments) || !Array.isArray(value.surfaces)) return undefined
    const names = Object.entries(value.names ?? {}).filter(([, name]) => typeof name === 'string').slice(0, 1000)
    return { ...(controllers(value, lost, 300) ?? { assignments: [], surfaces: [], knobs: null }), names: Object.fromEntries(names) }
  },
}

/** A stored copy with only what can be used, or null. `odd` has the settings that cannot, and `left` says so. */
function read(raw) {
  if (raw?.format !== FORMAT || !Number.isFinite(raw.made) || !Array.isArray(raw.parts)) return null
  const left = []
  const odd = new Set()
  const parts = []
  for (const row of raw.parts) {
    const part = PARTS.find(({ id }) => id === row?.id)
    if (!part || !row.values || typeof row.values !== 'object' || parts.some(({ id }) => id === part.id)) return null
    if (part.adds) {
      const [, check] = part.values[part.id]
      const [was, brought] = [row.values.was, row.values.brought].map((list) => check(list, () => left.push(part.name)))
      if (!was || !brought) return null
      parts.push({ id: part.id, values: { was, brought } })
      continue
    }
    const values = {}
    for (const [key, [name, check]] of Object.entries(part.values)) {
      if (row.values[key] === undefined) continue
      const lost = () => left.push(`${part.name}: ${name}`)
      const value = (STORED[key] ?? check)(row.values[key], lost)
      if (value !== undefined) values[key] = value
      else {
        odd.add(key)
        lost()
      }
    }
    parts.push({ id: part.id, values })
  }
  const added = (list) => (Array.isArray(list) ? list : []).filter((one) => whole(one?.id, 0, 2 ** 32) && whole(one.sum, 0, 2 ** 32))
  return { made: raw.made, parts, templates: added(raw.templates), sounds: added(raw.sounds), odd, left: [...new Set(left)] }
}

/** A list without what a file added to it, and with what it took the place of. What a person kept or changed since stays. */
function listBefore({ was, brought }, now) {
  const [came, here, old] = [brought, now, was].map((list) => new Map(list.map((row) => [row.name, row])))
  const untouched = (name) => !here.has(name) || same(here.get(name), came.get(name))
  return [
    ...was.flatMap((row) => (came.has(row.name) && untouched(row.name) ? [row] : here.has(row.name) ? [here.get(row.name)] : [])),
    ...now.filter(({ name }) => !old.has(name) && !(came.has(name) && untouched(name))),
  ]
}

const listNow = (storage, id) => {
  const list = saved(storage, LISTS[id])
  return Array.isArray(list) ? list.filter((row) => row && typeof row.name === 'string') : []
}

/** The kept keys as the app takes them. Without a word about chains they were those of the app, and those must come back too. */
const keysBefore = (text) => (text.split('\n').includes('!chains') ? text : `${text}\n!chains first`)

/** Puts back what a copy has. Returns `{ problems, stored }`; without `stored` it can be tried again. */
function putBack(copy, host) {
  const { settings, storage, controls } = host
  let stored = true
  const choices = copy.parts.filter(({ id }) => !LISTS[id]).map(({ id, values }) => {
    const all = Object.keys(PARTS.find((part) => part.id === id).values).filter((key) => !copy.odd.has(key))
      .map((key) => [key, values[key] ?? UNSET[key]]).filter(([key, value]) => key === 'controllers' || value !== undefined)
    return { id, values: Object.fromEntries(all.map(([key, value]) => [key, key === 'sounds' ? JSON.parse(value) : key === 'shortcuts' ? keysBefore(value) : value])) }
  })
  const problems = bringSettings(choices, { ...host, controls: { bring: controls.restore } })
  for (const { id, values } of copy.parts) {
    if (LISTS[id]) {
      try {
        const list = listBefore(values, listNow(storage, id))
        if (list.length) storage.setItem(LISTS[id], JSON.stringify(list))
        else storage.removeItem(LISTS[id])
      } catch {
        stored = false
      }
      continue
    }
    // Exactly as it was, also what was not chosen then.
    for (const key of Object.keys(PARTS.find((part) => part.id === id).values)) {
      if (!copy.odd.has(key) && settings.set(key, values[key]) === false) stored = false
    }
  }
  return { problems, stored }
}

/** For each part of a copy what is here and what comes back, like `compare`. */
function difference(copy, host) {
  const { settings, storage } = host
  const here = collectSettings(host)
  const values = Object.assign({}, ...copy.parts.filter(({ id }) => !LISTS[id]).map((part) => part.values))
  const kept = { get: (key) => (copy.odd.has(key) ? settings.get(key) : values[key]), set() {} }
  const lists = Object.fromEntries(copy.parts.filter(({ id }) => LISTS[id]).map(({ id, values }) => [LISTS[id], JSON.stringify(listBefore(values, listNow(storage, id)))]))
  const then = collectSettings({ settings: kept, storage: { getItem: (key) => lists[key] ?? null }, controls: createControls({ settings: kept, navigator: {} }) })
  return copy.parts.map(({ id }) => {
    const part = PARTS.find((one) => one.id === id)
    const pick = (from) => clean(part, Object.fromEntries(Object.keys(part.values).filter((key) => from[key] !== undefined).map((key) => [key, from[key]])), () => {})
    const [now, comes] = [pick(here), pick(then)]
    return { id, name: part.name, now: tells(id, now), comes: tells(id, comes), equal: same(now, comes) }
  })
}

const sumOf = (sound) => crcOf(new Blob([JSON.stringify(sound)]))

/**
 * Brings settings in with a way back. `host()` gives what `bringSettings` needs, `templates` and `sounds` are the person's own,
 * and `changed(kept)` hears whether there is a way back. Each file that is brought in keeps a copy, and going back uses the newest.
 */
export function createWayBack({ host, templates, sounds, changed, store = openBeforeStore(), now = Date.now }) {
  async function newest() {
    for (const id of (await store.ids()).sort((a, b) => b - a)) {
      const copy = read(await store.get(id))
      if (copy) return { id, copy }
    }
    return null
  }

  const tell = async () => changed(!!(await newest().catch(() => null)))

  /** What came with the file and is still as it came, and the names of what was changed since. */
  async function added(copy) {
    const [go, stay] = [{ templates: [], sounds: [] }, []]
    const sort = async (kind, list, sum) => {
      for (const { id, sum: came } of copy[kind]) {
        const one = list.find((other) => other.id === id)
        if (one) (await sum(one).catch(() => null)) === came ? go[kind].push(one) : stay.push(one.name)
      }
    }
    // One that opens for every new song is in use.
    if (copy.templates.length) await sort('templates', await templates.rows(), async ({ id, every }) => (every ? null : crcOf(await templates.file(id))))
    if (copy.sounds.length) await sort('sounds', await sounds.list(), sumOf)
    return { go, stay }
  }

  return {
    tell,

    /** Takes `parts`, new `files` of templates and `own` sounds, or null. Resolves to what went wrong. Throws before any change. */
    async bring(parts, files, own) {
      const copy = copyOf(parts, host(), now())
      let id
      try {
        if (!read(copy)) throw Error('they could not be read')
        id = await store.add(copy)
      } catch (error) {
        throw Error(`Nothing was brought in. Your present settings could not be kept first, so there would be no way back: ${explain(error)}`)
      }
      const problems = bringSettings(parts, host())
      const note = async (kind, list) => {
        try {
          copy[kind] = await list()
          if (copy[kind].length) await store.put(id, copy)
        } catch (error) {
          problems.push(`Going back will leave the ${kind} that came in now: ${explain(error)}`)
        }
      }
      if (files.length) {
        const names = []
        problems.push(...await templates.bringAll(files, names))
        await note('templates', async () => {
          const rows = (await templates.rows()).filter(({ name }) => names.includes(name))
          return Promise.all(rows.map(async ({ id }) => ({ id, sum: await crcOf(await templates.file(id)) })))
        })
      }
      if (own) {
        const had = (await sounds.list()).map(({ id }) => id)
        if ((await own.add()) < 0) problems.push('Your own sounds could not be added. You may have too many already.')
        await note('sounds', async () => Promise.all((await sounds.list()).filter(({ id }) => !had.includes(id)).map(async (sound) => ({ id: sound.id, sum: await sumOf(sound) }))))
      }
      await tell()
      return problems
    },

    /** What going back would do, `{ id, made, rows, left }`, or null when nothing is kept. */
    async look() {
      const last = await newest()
      if (!last) return null
      const { go, stay } = await added(last.copy)
      const rows = difference(last.copy, host())
      for (const [kind, name] of [['sounds', 'Your own sounds and chains'], ['templates', 'Your own templates']]) {
        if (go[kind].length) rows.push({ id: kind, name, replaces: `Goes away again: ${quoted(go[kind].slice(0, 6).map((one) => one.name))}${go[kind].length > 6 ? ` and ${go[kind].length - 6} more` : ''}. The others stay.` })
      }
      if (stay.length) rows.push({ id: 'stay', name: 'Changed since it came, so it stays', replaces: quoted(stay) })
      return { id: last.id, made: last.copy.made, rows, left: last.copy.left }
    },

    /** Goes back to the copy `id` that `look` gave. Resolves to what to say. */
    async back(id) {
      const last = await newest()
      if (last?.id !== id) {
        await tell()
        throw Error('Nothing was changed: the kept settings are not the same any more. You may have gone back in another window.')
      }
      const { go } = await added(last.copy)
      const { problems, stored } = putBack(last.copy, host())
      let done = stored
      try {
        for (const { id } of go.templates) await templates.remove(id)
        if (go.sounds.length && !(await sounds.remove(go.sounds.map(({ id }) => id)))) done = false
        if (done) await store.remove(id)
      } catch (error) {
        problems.push(`Something could not be stored: ${explain(error)}`)
        done = false
      }
      await tell()
      if (!done) return ['Not everything could be stored. Your old settings are still kept, so make room and go back again.', ...problems].join(' ')
      const older = await newest().catch(() => null)
      return [`Everything is as it was on ${timeOf(last.copy.made)}.`, ...problems, older && `Go back once more to have it as on ${timeOf(older.copy.made)}.`].filter(Boolean).join(' ')
    },
  }
}
