// Import loose files or the contents of a folder, one batch at a time.
import { gather, decodeAll } from './gather.js'

/** Connects the folder picker and drop target to the page's import queue. */
export function connectFolders({ picker, enqueue, show, status, decode, openOurFile, openLiveSet, importMidi, importFile }) {
  const progress = (text) => status('\x1f' + text)
  const pending = new Set()
  picker.addEventListener('change', () => {
    start(picker.files)
    picker.value = ''
  })

  function stop(all = false) {
    for (const batch of pending) {
      batch.abort()
      if (!all) break
    }
  }

  function start(source, point) {
    const controller = new AbortController()
    const { signal } = controller
    pending.add(controller)
    // Read drop entries now, while the data transfer is available. Queue changes to the project.
    const scan = gather(source, { signal })
    enqueue(async () => {
      progress('Looking for audio and video…')
      try {
        const { files, problems, notice } = await scan
        if (signal.aborted) return status('Stopped. Imported 0 files.')
        const folder = !point || files.some((f) => f.path.includes('/'))
        if (!folder) {
          const ours = files.find((f) => f.kind === 'project' || /\.(bloodline|bloodtracks)$/i.test(f.file.name))
          if (ours) return openOurFile(ours.file)
          const live = files.find((f) => f.kind === 'live')
          if (live) return await openLiveSet(live.file)
        }
        const place = !folder && files.length <= 4 ? point : null
        const messages = problems.map((p) => p.message)
        if (notice) messages.push(notice)
        const sounds = []
        const midi = []
        for (const item of files) {
          const { path, kind } = item
          if (kind === 'audio' || kind === 'video') sounds.push(item)
          else if (!folder && kind === 'midi') midi.push(item)
          else {
            const reason = { live: 'a Live set', project: 'a project', midi: 'a MIDI file' }[kind] || 'not audio or video'
            messages.push(`${path} was skipped: ${reason}.`)
          }
        }
        // Loose MIDI files make note clips, with their own import report from the app.
        for (const { file, path } of midi) {
          if (signal.aborted) break
          try {
            await importMidi(file, ...point)
          } catch (error) {
            messages.push(`${path} was not imported: ${error.message}.`)
          }
        }
        if (midi.length && !sounds.length && !messages.length && !signal.aborted) return
        const ids = new Map()
        let duplicates = 0
        const result = await decodeAll(sounds, {
          signal, decode,
          progress: ({ finished, total }) => progress(`Importing audio · ${finished} of ${total}`),
          async each(item) {
            const id = await importFile(item, place, ids.get(item.sameAs), signal)
            if (item.sameAs !== undefined) duplicates++
            else if (id) ids.set(item.index, id)
          },
        })
        const count = ids.size
        const summary = `${result.stopped ? 'Stopped. ' : ''}Imported ${count} ${count === 1 ? 'file' : 'files'}.`
        const reused = duplicates ? ` Reused identical audio ${duplicates} ${duplicates === 1 ? 'time' : 'times'}.` : ''
        messages.push(...result.problems.map((p) => p.message))
        if (messages.length) show([summary + reused, ...messages].join('\n'))
        else status(summary + reused)
      } finally {
        pending.delete(controller)
        progress('')
      }
    })
  }

  return { choose: () => picker.click(), start, stop }
}
