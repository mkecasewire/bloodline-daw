// The panel for backing up all songs and bringing them back. What it does is in backup.js and main.js.
import { desktop } from './desktop.js'
import { addsLittle } from './backup.js'
import { alreadyHere, downloaded, groups, wantedSongs } from './move-songs.js'

const size = (bytes) => (bytes < 1e6 ? 'under 1 MB' : bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`)
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const length = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
const date = (time) => (time ? new Date(time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'unknown date')

/** The line about the last backup. */
export const lastBackup = (last) => (last ? `Last backup: ${new Date(last).toLocaleDateString([], { dateStyle: 'long' })}` : 'No backup yet')

/** What the backup holds of the songs. */
export const saves = (songs, bytes) => `Saves ${count(songs, 'song')} with ${songs === 1 ? 'its' : 'their'} recordings (${size(bytes)})`

const markup = `
<style>
  #backup { width: min(560px, 92vw); max-height: 88dvh; overflow: auto; box-sizing: border-box; padding: 18px;
    color: var(--text); background: var(--field); border: 1px solid var(--detail-rule); font: 13px/1.45 system-ui, sans-serif }
  #backup::backdrop { background: #16161630 }
  #backup h2 { margin: 0; font-size: 16px }
  #backup p { margin: 10px 0 }
  #backup a { display: inline-block; padding: 4px 0; color: var(--link-ink) }
  #backup small { color: var(--dim-text-ink); font-size: 12px }
  #backup [data-buttons] { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px }
  #backup :is(button, select) { border: 1px solid var(--button-edge); border-radius: 0; padding: 5px 10px; color: inherit;
    background: var(--button); font: inherit; cursor: pointer }
  #backup button:hover { background: var(--button-hover) }
  #backup button[data-main] { background: var(--on); border-color: var(--on-edge); color: var(--white-ink) }
  #backup button:disabled { opacity: .5; cursor: default }
  #backup :focus-visible { outline: 2px solid var(--outline); outline-offset: 2px }
  #backup ul { list-style: none; margin: 10px 0; padding: 0; max-height: 40dvh; overflow: auto; border-block: 1px solid var(--soft-rule) }
  #backup li { display: flex; align-items: center; gap: 10px; padding: 6px 2px }
  #backup li label { flex: 1; min-width: 0; overflow-wrap: anywhere }
  #backup li small { display: block }
  #backup [data-fault] { font-weight: 600; color: var(--text) }
  #backup input[type=checkbox] { width: 18px; height: 18px; margin: 0; vertical-align: middle }
  #backup progress { width: 100%; accent-color: var(--on-ink) }
</style>
<h2 id="backup-title"></h2>
<div data-body></div>
<p data-status role="status"></p>
<div data-buttons></div>`

/**
 * Opens the panel. `songs` are the rows of the store, `last` the time of the last backup, `remind` whether to offer one.
 * `measure()` resolves to the number of earlier versions and the bytes that they add, `{ count, bytes }`.
 * `save(versions, progress, signal)` makes a backup, with `versions` resolving to whether they go in, and to what to say, or to null if the person changed their mind;
 * `read(files)` resolves to `{ songs, templates, sounds, settings, note }`; `bring(choice, progress)` brings the chosen parts in and
 * resolves to what to say. `check(files, progress, signal)` reads files without changing anything and resolves to what `checkBackup` gives.
 * `copies()` resolves to song files that the person picks in the folder with copies; it is null without such a folder. `choice` is `{ songs: [{ song, replace }], templates, sounds, settings }` with `replace` the id of a song.
 */
export function openBackup({ moveTo, fromBrowser, songs, last, remind, onRemind, manyFiles, measure, save, read, bring, check, copies }) {
  if (document.getElementById('backup')) return
  const panel = document.createElement('dialog')
  panel.id = 'backup'
  panel.setAttribute('aria-labelledby', 'backup-title')
  panel.innerHTML = markup
  const [title, body, status, buttons] = ['h2', '[data-body]', '[data-status]', '[data-buttons]'].map((name) => panel.querySelector(name))
  const picker = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: '.bloodbackup' })
  const tester = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: '.bloodbackup,.bloodline' })
  let busy = null
  // Whether earlier versions go in: what the person chose, or else what their size suggests.
  let chosen = null
  let measured = null

  function add(parent, tag, text = '', fields = {}) {
    const node = Object.assign(document.createElement(tag), { textContent: text }, fields)
    parent.append(node)
    return node
  }
  function button(text, action, main = false) {
    const node = add(buttons, 'button', text, { type: 'button', onclick: action })
    if (main) node.dataset.main = ''
    return node
  }
  function tick(parent, text, checked, fields = {}) {
    const label = add(parent, 'label')
    const box = add(label, 'input', '', { type: 'checkbox', checked, ...fields })
    label.append(` ${text}`)
    return { label, box }
  }

  /** Runs `work(progress, signal)` with a bar and resolves to what it says. `share` is how much of the work is done, if not by number. */
  async function run(text, work, { stop = 'Cancel', stopped = 'Stopped. The backup is not finished.' } = {}) {
    busy = new AbortController()
    body.replaceChildren()
    buttons.replaceChildren()
    const bar = add(body, 'progress', '', { ariaLabel: text })
    status.textContent = text
    button(stop, () => {
      busy.abort()
      status.textContent = 'Stopping…'
    }).focus()
    let said = ''
    try {
      said = (await work((done, total, name, share) => {
        bar.max = share === undefined ? total : 1
        bar.value = share ?? done
        if (!busy.signal.aborted) status.textContent = `${text} ${done + 1} of ${total}: ${name}`
      }, busy.signal)) ?? ''
    } catch (error) {
      said = busy.signal.aborted ? stopped : error.message
    }
    busy = null
    return said
  }

  async function fromDownloads() {
    title.textContent = 'Bring songs from your browser'
    add(body, 'p', 'In the browser where you made your songs, choose Other programs › Move to the Bloodline app… or Project › Back up all songs… in the project menu. Keep all the files together.')
    const pick = button('Choose backup files…', () => picker.click())
    button('Close', () => panel.close())
    pick.focus()
    try {
      const sets = groups(await fromBrowser.ask('backups'))
      if (!panel.open || title.textContent !== 'Bring songs from your browser') return
      if (!sets.length) {
        if (!status.textContent) status.textContent = 'No backups found in Downloads.'
        return
      }
      add(body, 'p', 'Backups in Downloads, newest first')
      const list = add(body, 'ul')
      for (const files of sets) {
        const row = add(list, 'li')
        const label = add(row, 'label')
        for (const file of files) add(label, 'div', `${file.name} · ${size(file.size)} · ${date(file.lastModified)}`)
        const use = add(row, 'button', 'Open', { type: 'button', ariaLabel: 'Open ' + files[0].name })
        use.onclick = async () => {
          let found
          const said = await run('Reading the backup…', async (_, signal) => {
            found = await read(await downloaded(fromBrowser, files, signal))
          }, { stopped: 'Stopped. Nothing was changed.' })
          if (found) choose(found)
          else first(said)
        }
        if (files === sets[0]) {
          use.dataset.main = ''
          use.focus()
        }
      }
    } catch (error) {
      status.textContent = `Could not list Downloads. Choose the backup files instead. ${error.message}`
    }
  }

  function first(said = '', saved = false) {
    title.textContent = moveTo ? 'Move to the Bloodline app' : 'Back up all songs'
    body.replaceChildren()
    buttons.replaceChildren()
    status.textContent = said
    if (fromBrowser) return void fromDownloads()
    const total = songs.reduce((sum, song) => sum + song.bytes, 0)
    add(body, 'p', `${saves(songs.length, total)}, your own templates and sounds, and your settings. Keep the backup on another disk or online.`)
    if (!desktop) add(body, 'p', 'Closing the last private window clears songs and recordings saved in private browsing. Back them up first.')
    if (manyFiles) add(body, 'p', 'The backup goes to your downloads. More than 1 GB comes as several files, and all of them belong to the backup.')
    if (moveTo) {
      add(body, 'p', 'The backup includes earlier versions and available plugin sound. Your songs stay in this browser.')
      add(body, 'p', 'Keep all parts of the backup together. In the installed program choose Other programs › Bring songs from your browser… and open this backup.')
      add(body, 'a', 'Download the Bloodline app for Windows', { href: moveTo, target: '_blank', rel: 'noopener' })
      const go = button('Back up', async () => {
        const result = await run('Backing up song', (progress, signal) => save(true, progress, signal))
        first(result.text ?? result)
      }, true)
      button('Close', () => panel.close())
      go.focus()
      return
    }
    add(add(body, 'p'), 'small', 'If finished sound of plugins is available, you can choose to include it in the next step.')
    measured ??= measure()
    const place = add(body, 'p')
    const { box: earlier } = tick(place, 'Earlier versions of the songs', chosen ?? false)
    earlier.onchange = () => (chosen = earlier.checked)
    const adds = add(place, 'small', 'Looking how much they add…')
    adds.setAttribute('style', 'display: block')
    const wanted = measured.then(({ count: versions, bytes }) => {
      adds.textContent = versions ? `${count(versions, 'version')}, which add ${size(bytes)}` : 'There are none yet.'
      earlier.disabled = !versions
      return (earlier.checked = versions > 0 && (chosen ?? addsLittle(bytes, total)))
    })
    // Without it, backing up says what is wrong.
    wanted.catch((error) => (adds.textContent = error.message))
    add(body, 'p', lastBackup(last))
    if (saved) add(body, 'p', 'Now make sure that the file can be opened. Click Check this backup… and choose the file that was just saved.')
    const { box } = tick(add(body, 'p'), 'Remind me after two weeks with changes', remind)
    box.onchange = () => onRemind((remind = box.checked))
    const go = button('Back up', async () => {
      const said = await run('Backing up song', (progress, signal) => save(chosen === null ? wanted : chosen, progress, signal))
      if (said.time) last = said.time
      first(said.text ?? said, !!said.text)
    }, !saved)
    go.disabled = !songs.length
    button('Bring songs back…', () => picker.click())
    const test = button(saved ? 'Check this backup…' : 'Check a backup…', () => tester.click(), saved)
    if (copies) button('Check copies in the folder…', async () => {
      try {
        await checkFiles(await copies())
      } catch (error) {
        status.textContent = error.message
      }
    })
    button('Close', () => {
      panel.close()
      // The event for that comes later, perhaps after a file that should open the panel again.
      panel.remove()
    })
    ;(saved ? test : go.disabled ? buttons.children[1] : go).focus()
  }

  function choose(found) {
    title.textContent = 'Bring songs back'
    body.replaceChildren()
    buttons.replaceChildren()
    status.textContent = found.note
    add(body, 'p', 'The songs are added to the ones here. Choose which.')
    const list = add(body, 'ul')
    const matched = new Set()
    const rows = found.songs.map((song) => {
      const same = alreadyHere(songs, song, matched)
      const empty = !(song.seconds > 0)
      const here = same ?? songs.find((mine) => mine.name === song.name && (!(mine.seconds > 0)) === empty)
      const row = add(list, 'li')
      const { label, box } = tick(row, song.name, !same)
      add(label, 'small', `${date(song.changed)}, ${length(song.seconds)}, ${size(song.bytes)}${song.versions.length ? `, with ${count(song.versions.length, 'earlier version')}` : ''}${here ? `. A song of that name is here, last changed ${date(here.changed)}.` : ''}`)
      const how = here && add(row, 'select', '', { ariaLabel: `What to do with ${song.name}` })
      if (how) for (const text of ['Keep both', 'Replace the one here']) how.add(new Option(text))
      return { song, same, here, box, how }
    })
    const more = add(body, 'p')
    const templates = found.templates.length > 0 && tick(more, `${count(found.templates.length, 'template')} of your own, added to the ones here`, true).box
    if (templates) add(more, 'br')
    const sounds = found.sounds && tick(more, 'Your own sounds, added to the ones here', true).box
    if (sounds) add(more, 'br')
    const settings = Object.keys(found.settings).length > 0 && tick(more, found.settings.parts?.length ? 'Your settings, including saved shortcuts, grooves or key names' : 'Your settings, such as theme and size', !songs.some(({ seconds }) => seconds > 0)).box
    const go = button('Bring back', async () => {
      const choice = {
        songs: rows.filter(({ box }) => box.checked).map(({ song, here, how }) => ({ song, replace: how?.selectedIndex === 1 ? here.id : 0 })),
        all: wantedSongs(rows.map(({ song, same, box }) => ({ song, same, chosen: box.checked }))),
        templates: templates?.checked ? found.templates : [],
        sounds: sounds?.checked ? found.sounds : null,
        settings: settings?.checked ? found.settings : null,
      }
      if (!choice.songs.length && !choice.templates.length && !choice.sounds && !choice.settings) {
        status.textContent = 'Choose what to bring back.'
        return
      }
      const replaced = choice.songs.filter(({ replace }) => replace)
      if (replaced.length && !go.dataset.sure) {
        go.dataset.sure = '1'
        go.textContent = `Yes, replace ${count(replaced.length, 'song')}`
        status.textContent = `This deletes ${replaced.map(({ song }) => `“${song.name}”`).join(', ')} here, with all earlier versions. You cannot undo that.`
        return
      }
      const said = await run('Bringing back song', (progress, signal) => bring(choice, progress, signal))
      songs = said.now ?? songs
      measured = null
      first(said.text ?? said)
    }, true)
    list.onchange = () => {
      delete go.dataset.sure
      go.textContent = 'Bring back'
      status.textContent = found.note
    }
    button('Back', () => first())
    go.focus()
  }

  async function checkFiles(files) {
    if (!files.length) return
    let found
    const said = await run('Checking', async (progress, signal) => void (found = await check(files, progress, signal)), { stop: 'Stop', stopped: 'Stopped. Nothing was changed.' })
    if (found) checked(found)
    else first(said)
  }

  /** What `check` found, with a button to bring one song in. */
  function checked(found, said) {
    title.textContent = 'Check a backup'
    body.replaceChildren()
    buttons.replaceChildren()
    const bad = found.songs.filter(({ faults }) => faults.length).length
    const all = count(found.songs.length, 'song')
    status.textContent = said ?? (found.good ? `Everything was read and can be opened: ${all}.` : bad ? `${bad} of ${all} ${bad === 1 ? 'has' : 'have'} a fault.` : 'Something else in this file has a fault. See above.')
    add(body, 'p', `${said === undefined ? 'Nothing here was changed. ' : ''}Bring in adds one song beside the ones here.`)
    const list = add(body, 'ul')
    for (const { name, seconds, changed, tracks, faults, song } of found.songs) {
      const row = add(list, 'li')
      // As wide as the names in the other list.
      const text = add(row, 'label', name)
      const about = [length(seconds), tracks !== null && count(tracks, 'track'), date(changed)].filter(Boolean).join(', ')
      add(text, 'small', song || tracks !== null ? about : date(changed))
      const state = add(text, 'small', faults.length ? `${faults.join('. ').replace(/\.$/, '')}.` : 'Complete')
      if (faults.length) state.dataset.fault = ''
      if (song) add(row, 'button', 'Bring in', { type: 'button', ariaLabel: `Bring in ${name}`, onclick: async () => {
        const said = await run('Bringing back song', (progress, signal) => bring({ songs: [{ song, replace: 0 }], all: [song], templates: [], sounds: null, settings: null }, progress, signal))
        songs = said.now ?? songs
        measured = null
        checked(found, said.text ?? said)
      } })
    }
    if (!found.songs.length) list.remove()
    for (const note of found.notes) add(body, 'p', note)
    button('Back', () => first()).focus()
  }

  tester.onchange = () => {
    const files = [...tester.files]
    tester.value = ''
    void checkFiles(files)
  }
  picker.onchange = async () => {
    const files = [...picker.files]
    picker.value = ''
    if (!files.length) return
    status.textContent = 'Reading the backup…'
    try {
      choose(await read(files))
    } catch (error) {
      status.textContent = error.message
    }
  }
  // Esc must not leave work behind that nobody sees.
  panel.oncancel = (event) => {
    if (busy) event.preventDefault()
  }
  panel.onclose = () => panel.remove()
  document.body.append(panel)
  panel.showModal()
  first()
  return {
    /** Shows the songs of files that were dropped or opened elsewhere. */
    async open(files) {
      try {
        choose(await read(files))
      } catch (error) {
        status.textContent = error.message
      }
    },
  }
}
