// Files are structured-cloned as blobs in a library separate from projects and backups.
// Only the current file is decoded. Marks and profiles are small enough to keep for all eight.
export async function library(songs) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('bloodline-references', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('songs')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('songs', songs ? 'readwrite' : 'readonly')
      const store = tx.objectStore('songs')
      const result = songs ? store.put(songs, 'list') : store.get('list')
      tx.oncomplete = () => resolve(result.result ?? [])
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

function stamp(seconds) {
  if (seconds == null) return '–'
  return Math.floor(seconds / 60) + ':' + (Math.floor(seconds * 10) % 600 / 10).toFixed(1).padStart(4, '0')
}

/** Host request 259. Only names, marks and listening settings go to the panel. */
export function createReferences({ pickFile, decode, measure, monitor, position, show, match, store = library }) {
  let songs
  let chosen = 0
  let active = null
  let hearing = false
  let bar = false
  let band = 0
  let looped = false
  let busy = false
  let generation = 0

  function display(note = '') {
    const song = songs?.[chosen]
    const marks = song ? stamp(song.start) + ' – ' + stamp(song.end) : ''
    show({ names: songs?.map(s => s.file.name) ?? [], chosen, hearing, bar, band, looped, marks, note })
  }

  function reset() {
    generation++
    if (active) monitor(null)
    active = null
    hearing = bar = looped = false
    band = 0
    if (songs) display()
  }

  async function perform(arg) {
    if (arg === 9) return reset()
    if (busy) return display('Wait for the song to load.')
    const request = generation
    busy = true
    let note = ''
    try {
      // Open the picker during the gesture, before waiting for storage.
      const files = arg === 1 ? await pickFile(true) : null
      songs ??= await store().catch(() => [])
      if (request !== generation) return
      if (arg === 0) return display()
      let dirty = false
      let decoded
      let index = chosen
      if (arg === 1) {
        if (!files?.length) return display()
        for (const file of files) {
          if (request !== generation) return
          if (songs.length >= 8) { note = 'Only eight songs fit. Remove one to add another.'; break }
          display('Reading ' + file.name + '…')
          decoded = null
          try {
            const audio = await decode(file)
            const profile = await measure(audio)
            if (request !== generation) return
            songs.push({ file, profile, seconds: audio.channels[0].length / audio.rate })
            index = songs.length - 1
            decoded = audio
            dirty = true
          } catch (error) {
            note = 'Could not add ' + file.name + '. ' + error.message
          }
        }
        if (!dirty) return display(note)
      } else if (arg === 8) {
        if (!songs.length) return display()
        songs.splice(chosen, 1)
        chosen = Math.max(0, Math.min(chosen, songs.length - 1))
        reset()
        await store(songs).catch(() => { note = 'No room to keep this change after the tab closes.' })
        return display(note)
      } else if (arg >= 20 && arg < 28) index = arg - 20

      const song = songs[index]
      if (!song) return display('Add a reference song first.')
      if (arg === 7) {
        reset()
        return match(song.file.name, song.profile)
      }
      if (arg === 3) {
        bar = !bar
        return display()
      }
      if (song !== active) {
        if (!decoded) {
          display('Reading ' + song.file.name + '…')
          decoded = await decode(song.file)
          if (request !== generation) return
        }
        chosen = index
        looped = false
        active = song
      }
      if (arg === 2 || arg >= 1000) hearing = !hearing
      if (arg >= 10 && arg <= 13) band = arg - 10
      if (arg === 4 || arg === 5) {
        const at = Math.max(0, position())
        const place = looped ? song.start + at % (song.end - song.start) : at % song.seconds
        if (arg === 4) {
          song.start = place
          if (song.end <= place + 0.02) song.end = null
        } else if (place > (song.start ?? 0) + 0.02) {
          song.start ??= 0
          song.end = place
        } else note = 'Mark the end after the start.'
        dirty = !note
        if (dirty) looped = false
      }
      if (arg === 6) {
        if (song.end > song.start) looped = !looped
        else note = 'Mark the start and end first.'
      }
      monitor({ channels: decoded?.channels, lufs: song.profile[4], hearing, band, looped,
        start: song.start, end: song.end, delay: arg >= 1000 ? (arg - 1000) / 1000 : 0 })
      if (dirty) await store(songs).catch(() => { note = 'No room to keep this change after the tab closes.' })
      display(note)
    } catch (error) {
      display('Could not use the reference song. ' + error.message)
    } finally {
      busy = false
    }
  }

  return { perform, reset }
}
