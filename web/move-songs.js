import { readBackup } from './backup.js'
import { GROOVES, KEY_NAMES, readSettings, saved, writeSettings } from './settings-file.js'

// Reuse the settings file validators. The extra entry is optional for older backups.
export async function personalBackup(settings) {
  const shortcuts = settings.get('shortcuts')
  let storage
  try { storage = globalThis.localStorage } catch { /* Private browsing can deny access. */ }
  const grooves = saved(storage, GROOVES)
  const keyNames = saved(storage, KEY_NAMES)
  if (!shortcuts && !grooves?.length && !keyNames?.length) return null
  return writeSettings({ values: { shortcuts, grooves, keyNames }, templates: [] })
}

// The first file is Name.bloodbackup, the others Name part 2.bloodbackup and so on.
const base = name => name.replace(/(?: part \d+)?\.bloodbackup$/i, '')

export function groups(files) {
  const sets = new Map()
  for (const file of files) {
    const name = base(file.name)
    if (!sets.has(name)) sets.set(name, [])
    sets.get(name).push(file)
  }
  return [...sets.values()]
}

// Keep messages bounded even for a malformed backup. Older files have only their names to go by.
export function missingParts(parts) {
  const sets = new Map()
  for (const { name, made, part, more } of parts) {
    const key = made || base(name)
    if (!sets.has(key)) sets.set(key, { name: base(name), have: new Set(), last: 1 })
    const group = sets.get(key)
    const n = part ?? Number(name.match(/ part (\d+)\.bloodbackup$/i)?.[1] ?? 1)
    group.have.add(n)
    group.last = Math.max(group.last, n + (more ? 1 : 0))
  }
  const missing = []
  for (const { name, have, last } of sets.values()) {
    for (let n = 1; n <= last && missing.length < 10; n++) {
      if (!have.has(n)) missing.push(name + (n > 1 ? ' part ' + n : '') + '.bloodbackup')
    }
  }
  return missing
}

// Stream each backup to a browser Blob in small messages, even for files above Electron's IPC size limit.
export async function downloaded(desktop, files, signal) {
  const out = []
  for (const { name, size, lastModified } of files) {
    let at = 0
    const stream = new ReadableStream({
      async pull(controller) {
        signal?.throwIfAborted()
        if (at === size) return controller.close()
        const bytes = await desktop.ask('backupPiece', name, at)
        controller.enqueue(bytes)
        at += bytes.length
      },
    })
    out.push(new File([await new Response(stream).blob()], name, { lastModified }))
  }
  return out
}

// As in the ordinary backup panel, matching names can still be selected explicitly. Include songs of length zero.
export function alreadyHere(rows, song) {
  return rows.find(row => row.name === song.name)
}

export async function readBackups(chosen) {
  const all = { songs: [], templates: [], sounds: null, settings: {}, note: '' }
  const notes = [], parts = []
  for (const file of chosen) {
    try {
      const { songs, templates, sounds, settings: values, complete, personalFile, made, part, more } = await readBackup(file)
      if (part && made && parts.some(p => p.made === made && p.part === part)) continue
      parts.push({ name: file.name, made, part, more })
      all.songs.push(...songs)
      all.templates.push(...templates)
      all.sounds ??= sounds
      Object.assign(all.settings, values)
      if (personalFile) {
        const personal = await readSettings(personalFile)
        all.settings.parts = personal.parts.filter(({ id }) => ['keys', 'grooves', 'keyNames'].includes(id))
      }
      if (!complete) notes.push(`${file.name} is damaged or was cut off. What is listed can still be brought back.`)
    } catch (error) {
      notes.push(`${file.name}: ${error.message}`)
    }
  }
  for (const name of missingParts(parts)) notes.push(`Missing file: ${name}. Choose all the files together.`)
  all.note = notes.join(' ')
  if (!all.songs.length && !all.templates.length && !all.sounds) throw Error(all.note || 'There is nothing in this backup.')
  return all
}
