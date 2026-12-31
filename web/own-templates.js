// The songs a person keeps as templates. They lie in a database of their own, apart from the songs: each is a whole
// .bloodline file, so that one cannot change with a song, and is read with all the checks of such a file. See "Templates" in
// docs/architecture.md.
import { wording } from './desktop.js'
import { archive, PROJECT_ENTRY, unpackProject, writeArchive } from './bundle.js'

export const TEMPLATE_FILE = /\.bloodtemplate$/i
const LIST_KEY = 'list'
// Chromium refuses values over 127 MB.
const PIECE = 32 * 1024 * 1024
// How much of a song the small picture shows; the app refuses more.
const PICTURE_TRACKS = 12
const PICTURE_CLIPS = 12

const blank = () => ({ next: 1, rows: [] })
/** Why something could not be stored, as the end of a sentence. */
export const explain = (error) =>
  (error?.name === 'QuotaExceededError' ? wording('the browser has no storage space left for this site', 'Bloodline has no storage space left') : error?.message || 'the operation stopped').replace(/\.?$/, '.')

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('bloodline-templates', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('list')
      request.result.createObjectStore('files')
    }
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
  })
}

/** What the list of the app shows of a project: `{ tracks, bpm, clips, lines }`. A line is a track with its clips. */
export function picture(json) {
  const { project } = JSON.parse(new TextDecoder().decode(json))
  const bpm = Array.isArray(project.bpm) ? project.bpm[0].bpm : project.bpm
  const ends = (clip) => clip.start + (clip.dur * (clip.tempo || bpm)) / 60
  const length = Math.max(1, ...project.clips.map(ends))
  const lines = project.tracks.slice(0, PICTURE_TRACKS).map(({ id, colour, group }) => {
    const spans = []
    for (const clip of project.clips.filter(({ track }) => track === id).sort((a, b) => a.start - b.start)) {
      const [from, to] = [Math.max(0, clip.start / length), Math.min(1, ends(clip) / length)]
      const last = spans.at(-1)
      if (last && from - last[1] < 0.02) last[1] = Math.max(last[1], to)
      else if (spans.length < PICTURE_CLIPS) spans.push([from, to])
    }
    return { colour, inside: !!group, spans: spans.flat() }
  })
  const clips = project.clips.length > 0 || (project.cells ?? []).some(({ clip }) => clip)
  return { tracks: project.tracks.length, bpm, clips, lines }
}

const nameOf = (json) => JSON.parse(new TextDecoder().decode(json)).project.name

/** The file of a template in pieces that the database takes. */
async function packed(json, samples) {
  const { entries, totalSize } = archive(PROJECT_ENTRY, json, samples)
  const pieces = []
  for (let at = 0; at < totalSize; at += PIECE) pieces.push(new Uint8Array(Math.min(PIECE, totalSize - at)))
  await writeArchive(entries, totalSize, async (data, position) => {
    const bytes = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data
    for (let done = 0; done < bytes.length; ) {
      const place = (position + done) % PIECE
      const part = bytes.subarray(done, done + PIECE - place)
      pieces[Math.floor((position + done) / PIECE)].set(part, place)
      done += part.length
    }
  })
  return { pieces, size: totalSize }
}

function freeName(name, rows) {
  const taken = new Set(rows.map((row) => row.name.toLowerCase()))
  if (!taken.has(name.toLowerCase())) return name
  for (let n = 2; ; n++) if (!taken.has(`${name} ${n}`.toLowerCase())) return `${name} ${n}`
}

/** The storage of templates. Every change is one transaction: it is written whole, or everything stays as it was. */
export function openTemplateStore() {
  let opened
  const database = () => {
    opened ??= openDatabase()
    opened.catch(() => (opened = undefined))
    return opened
  }

  async function transaction(mode, run) {
    const tx = (await database()).transaction(['list', 'files'], mode, { durability: mode === 'readwrite' ? 'strict' : 'default' })
    return new Promise((resolve, reject) => {
      let result, failure
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(failure ?? tx.error ?? Error('the operation stopped'))
      const [list, files] = [tx.objectStore('list'), tx.objectStore('files')]
      list.get(LIST_KEY).onsuccess = ({ target }) => {
        try {
          const all = target.result ?? blank()
          result = run(all, files)
          if (mode === 'readwrite') list.put(all, LIST_KEY)
        } catch (error) {
          failure = error
          tx.abort()
        }
      }
    })
  }

  const find = ({ rows }, id) => {
    const row = rows.find((one) => one.id === id)
    if (!row) throw Error('This template is not here any more.')
    return row
  }

  async function file(id) {
    const parts = []
    const row = await transaction('readonly', (list, files) => {
      const row = find(list, id)
      for (let i = 0; i < row.pieces; i++) files.get([id, i]).onsuccess = ({ target }) => (parts[i] = target.result)
      return row
    })
    const blob = new Blob(parts.filter(Boolean))
    if (blob.size !== row.size) throw Error(`The template “${row.name}” is damaged: a part of it is missing.`)
    return { row, blob }
  }

  return {
    rows: async () => (await transaction('readonly', (list) => list)).rows.sort((a, b) => a.name.localeCompare(b.name)),
    file,

    /**
     * Keeps a project with its audio, in place of the template `id` if that is not 0, under the name that the project has. A
     * name that another one has gets a number. Resolves to the name.
     */
    async keep(id, json, samples) {
      const about = picture(json)
      const { pieces, size } = await packed(json, samples)
      return transaction('readwrite', (list, files) => {
        let row = list.rows.find((one) => one.id === id)
        if (!row) {
          row = { id: list.next++, every: false, pieces: 0 }
          list.rows.push(row)
        }
        for (let i = pieces.length; i < row.pieces; i++) files.delete([row.id, i])
        pieces.forEach((piece, i) => files.put(piece, [row.id, i]))
        const name = freeName(nameOf(json), list.rows.filter((one) => one !== row && one.name))
        Object.assign(row, about, { name, size, pieces: pieces.length })
        return name
      })
    },

    /** Has one template open for every new song, or with `on` false none. */
    every: (id, on) => transaction('readwrite', (list) => {
      find(list, id)
      for (const row of list.rows) row.every = on && row.id === id
    }),

    remove: (id) => transaction('readwrite', (list, files) => {
      const row = find(list, id)
      for (let i = 0; i < row.pieces; i++) files.delete([id, i])
      list.rows = list.rows.filter((one) => one !== row)
    }),
  }
}

async function sameBytes(a, b) {
  if (a.size !== b.size) return false
  for (let at = 0; at < a.size; at += PIECE) {
    const [x, y] = await Promise.all([a, b].map(async (blob) => new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer())))
    if (x.some((byte, i) => byte !== y[i])) return false
  }
  return true
}

/**
 * Connects the templates of the app to storage, files and songs. `request()` gives what the app wants, `list(rows)` hands it the
 * templates, `song()` tells which song is open, `json()` gives it, `sample(id)` its audio, `make(json, name, clips)` a
 * project as a template or null, `check(name, unpacked)` a file as `{ json, ids, samples }` or throws, `open(name, checked)`
 * makes a song of that, and `empty()` one without anything. `enqueue` runs jobs one after another and shows what they throw,
 * and `replace(job)` one that ends in another song; see `createHold`.
 */
export function createOwnTemplates({ request, list, song, json, sample, make, check, open, empty, leave, replace, enqueue, status, report, download, title, storage = openTemplateStore() }) {
  let picker
  let unreadable = false

  async function tell() {
    try {
      list((await storage.rows()).map(({ id, name, every, tracks, bpm, clips, lines }) => ({ id, name, every, tracks, bpm, clips, lines })))
      unreadable = false
    } catch (error) {
      if (!unreadable) console.warn('The templates cannot be read', error)
      unreadable = true
    }
  }

  /** A template as it is stored, checked for damage. */
  async function whole(id) {
    const { row, blob } = await storage.file(id)
    const unpacked = await unpackProject(blob).catch((error) => {
      throw Error(`The template “${row.name}” cannot be opened. ${error.message}`)
    })
    return { row, blob, checked: check(`The template “${row.name}”`, unpacked) }
  }

  /** A change of the stored templates. `failed` begins the sentence for a person. */
  function change(failed, work) {
    enqueue(async () => {
      let done = ''
      try {
        done = (await work()) ?? ''
      } catch (error) {
        throw Error(`${failed}: ${explain(error)}`)
      } finally {
        status(done)
        await tell()
      }
    })
  }

  const lost = (name, { ids, samples }) => {
    const missing = ids.length - samples.size
    if (missing) report(`“${name}” lacks ${missing} audio ${missing === 1 ? 'file' : 'files'}, so what uses them is silent.`)
  }

  /** Keeps what a file holds. Resolves to the name, or null if the same template is here already. */
  async function bring(name, blob) {
    const checked = check(name, await unpackProject(blob))
    const { pieces, size } = await packed(checked.json, checked.samples)
    const file = new Blob(pieces)
    for (const row of await storage.rows()) {
      if (row.size !== size) continue
      const other = await storage.file(row.id).catch(() => null)
      if (other && (await sameBytes(other.blob, file))) return null
    }
    const kept = await storage.keep(0, checked.json, checked.samples)
    lost(kept, checked)
    return kept
  }

  function openFile(file) {
    change(`${file.name} was not added to your templates`, async () => {
      status(`Reading ${file.name}…`)
      const name = await bring(file.name, file)
      return name === null ? `The template in ${file.name} is here already.` : `Added “${name}” to your templates.`
    })
  }

  function keep({ id, name, clips }) {
    const from = song()
    change('The template was not kept', async () => {
      if (song() !== from) throw Error('another song was opened meanwhile.')
      status('Keeping the template…')
      const made = make(json(), name, clips)
      if (!made) throw Error('the song could not be read.')
      const checked = { ids: made.ids, samples: new Map() }
      for (const one of made.ids) {
        const audio = await sample(one)
        if (audio) checked.samples.set(one, audio)
      }
      const kept = await storage.keep(id, made.json, checked.samples)
      lost(kept, checked)
      return `Kept “${kept}” as a template.`
    })
  }

  return {
    /** Gives the app the list, again whenever a person comes back from another tab, which may have changed it. */
    start() {
      globalThis.document?.addEventListener('visibilitychange', () => document.hidden || tell())
      return tell()
    },

    /** Does what the app asks for with effect 255. */
    perform() {
      const asked = request()
      const { act, id, name } = asked
      if (act === 'keep') keep(asked)
      if (act === 'rename') change('The template was not renamed', async () => {
        const { checked } = await whole(id)
        const made = make(checked.json, name, true)
        if (!made) throw Error('it could not be read.')
        await storage.keep(id, made.json, checked.samples)
      })
      if (act === 'every') change('That was not changed', () => storage.every(id, asked.every))
      if (act === 'delete') change('The template was not deleted', () => storage.remove(id))
      if (act === 'save') change('The template was not saved to a file', async () => {
        const { row, blob } = await whole(id)
        download(blob, `${title(row.name)}.bloodtemplate`)
        return `Saved ${title(row.name)}.bloodtemplate.`
      })
      if (act === 'start') {
        leave()
        replace(async (wanted) => {
          if (!id) return empty()
          const { row, checked } = await whole(id)
          if (wanted()) await open(row.name, checked)
        })
      }
      if (act === 'choose') {
        if (!picker) {
          picker = Object.assign(document.createElement('input'), { type: 'file', accept: '.bloodtemplate' })
          picker.addEventListener('change', () => {
            const [file] = picker.files
            picker.value = ''
            if (file) openFile(file)
          })
        }
        picker.click()
      }
    },

    /** The template for every new song as `{ name, checked }`, or null. One that cannot be opened is reported. */
    async forNewSong() {
      const row = (await storage.rows().catch(() => [])).find(({ every }) => every)
      if (!row) return null
      try {
        return { name: row.name, checked: (await whole(row.id)).checked }
      } catch (error) {
        report(`${error.message} This song is empty instead.`)
        return null
      }
    },

    openFile,

    /** For a backup: the templates, and the file of one, checked for damage. */
    rows: () => storage.rows(),
    file: async (id) => (await whole(id)).blob,

    /** Takes one away again. */
    async remove(id) {
      await storage.remove(id)
      await tell()
    },

    /** Adds templates of a backup to those here, their names to `added`. Resolves to what could not be added, as sentences. */
    async bringAll(templates, added = []) {
      const problems = []
      for (const { name, file } of templates) {
        try {
          const kept = await bring(name, file)
          if (kept !== null) added.push(kept)
        } catch (error) {
          problems.push(`The template “${name}” was not brought back: ${explain(error)}`)
        }
      }
      await tell()
      return problems
    },
  }
}
