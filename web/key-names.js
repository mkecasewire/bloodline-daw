// The names of the keys of an instrument: a line for each key, ready lists, and lists kept for the next song.
import { lend, pull } from './wasm.js'

const KEY = 'bloodline-key-names'
const LARGEST = 65536

/** The drums of General MIDI, from key 35 to 81. */
export const GENERAL_DRUMS = [
  'Acoustic bass drum', 'Bass drum', 'Side stick', 'Acoustic snare', 'Hand clap', 'Electric snare', 'Low floor tom',
  'Closed hi-hat', 'High floor tom', 'Pedal hi-hat', 'Low tom', 'Open hi-hat', 'Low-mid tom', 'High-mid tom', 'Crash cymbal 1',
  'High tom', 'Ride cymbal 1', 'Chinese cymbal', 'Ride bell', 'Tambourine', 'Splash cymbal', 'Cowbell', 'Crash cymbal 2',
  'Vibraslap', 'Ride cymbal 2', 'High bongo', 'Low bongo', 'Mute high conga', 'Open high conga', 'Low conga', 'High timbale',
  'Low timbale', 'High agogo', 'Low agogo', 'Cabasa', 'Maracas', 'Short whistle', 'Long whistle', 'Short guiro', 'Long guiro',
  'Claves', 'High wood block', 'Low wood block', 'Mute cuica', 'Open cuica', 'Mute triangle', 'Open triangle',
].map((name, i) => `${35 + i} ${name}`).join('\n')

/** Writes names as a list, one key to a line. */
export const listText = names => names.map(x => `${x.key} ${x.name.trim() || 'Key switch'}${x.is_switch ? ' [key switch]' : ''}\n`).join('')

export function savedLists(storage) {
  const list = () => JSON.parse(storage.getItem(KEY) ?? '[]')
  return { list, keep: item => storage.setItem(KEY, JSON.stringify([item, ...list().filter(x => x.name !== item.name)])) }
}

export function openKeyNames({ exports: x, handle, wake }, download, styles) {
  if (document.getElementById('key-names')) return
  const bytes = pull(x, Uint8Array, (ptr, length) => x.app_key_names(handle, ptr, length))
  if (!bytes.length) return
  const { key, names, keys } = JSON.parse(new TextDecoder().decode(bytes))
  const encode = text => new TextEncoder().encode(text)
  const panel = document.createElement('dialog')
  panel.id = 'key-names'
  panel.setAttribute('aria-labelledby', 'key-names-title')
  panel.innerHTML = `
    <style>
      #key-names { background:var(--field); color:var(--text); border:1px solid var(--detail-rule);
        width:min(430px,88vw); font:13px/1.5 system-ui,sans-serif }
      #key-names h2 { font-size:16px; margin:0 }
      #key-names p { display:flex; flex-wrap:wrap; gap:8px; margin:9px 0 }
      #key-names :is(input:not([type=checkbox]), button, select) { background:var(--button); color:inherit; font:inherit;
        border:1px solid var(--button-edge); padding:4px 8px; max-width:100%; min-width:0 }
      #key-names button:hover { background:var(--button-hover) }
      #key-names .rows { height:min(300px,42vh); overflow-y:auto; border:1px solid var(--detail-rule); padding:4px }
      #key-names .rows div { display:flex; align-items:center; gap:8px; padding:1px 0 }
      #key-names .rows span { width:64px; text-align:right }
      #key-names .rows input:not([type=checkbox]) { flex:1; padding:2px 6px }
      #key-names .rows label { display:flex; align-items:center; gap:6px }
      #key-names [type=checkbox] { width:18px; height:18px; margin:0 }
      #key-names .grow { flex:1 }
    </style>
    <h2 id="key-names-title">Names of the keys</h2>
    <p>They belong to the instrument of this track. The notes of a key switch lie apart at the bottom and stay where they are
      when you transpose or quantise.</p>
    <div class="rows"></div>
    <p><select class="grow" aria-label="List to use"></select><button id="use">Use list</button></p>
    <p><input class="grow" aria-label="Name of the list" placeholder="Name of the list" maxlength="64"><button id="keep">Keep list</button></p>
    <p><button id="open">Open file…</button><button id="save">Save file</button><button id="styles">Playing styles…</button></p>
    <p><button id="apply">Apply</button><button id="close">Cancel</button></p>
    <div role="status"></div>`
  const find = selector => panel.querySelector(selector)
  const say = message => { find('[role=status]').textContent = message }
  // The highest key is on top, as in the note editor.
  const rows = keys.map((label, number) => {
    const row = document.createElement('div')
    const span = Object.assign(document.createElement('span'), { textContent: `${label}  ${number}` })
    const name = Object.assign(document.createElement('input'), { maxLength: 64 })
    name.setAttribute('aria-label', `Name of ${label}`)
    const label2 = document.createElement('label')
    const box = Object.assign(document.createElement('input'), { type: 'checkbox' })
    box.setAttribute('aria-label', `${label} is a key switch`)
    label2.append(box, ' Key switch')
    row.append(span, name, label2)
    find('.rows').prepend(row)
    return { name, box, row }
  })
  const show = list => {
    for (const { name, box } of rows) { name.value = ''; box.checked = false }
    for (const x of list) { rows[x.key].name.value = x.name; rows[x.key].box.checked = x.is_switch }
  }
  const now = () => rows.flatMap(({ name, box }, number) =>
    name.value.trim() || box.checked ? [{ key: number, name: name.value, is_switch: box.checked }] : [])
  const read = bytes => JSON.parse(new TextDecoder().decode(
    lend(x, [bytes], (from, size) => pull(x, Uint8Array, (ptr, length) => x.app_key_list(from, size, ptr, length)))))

  const ready = [{ name: 'General MIDI drums', text: GENERAL_DRUMS }, { name: 'Empty list', text: '' }]
  let kept = []
  const choose = find('select')
  function list() {
    try { kept = savedLists(localStorage).list() } catch { say('Could not open the lists you kept. You can still use files.') }
    choose.replaceChildren(...[...ready, ...kept].map(x => new Option(x.name)))
  }
  function take(bytes, name) {
    if (bytes.length > LARGEST) return say('That file is too large for a list of keys.')
    const { names, left_out } = read(bytes)
    if (!names.length && left_out) return say('No names found. Each line needs a key from 0 to 127 and a name, such as “36 Kick”.')
    show(names)
    if (name) find('p input').value = name.slice(0, 64)
    const first = names[0] && rows[names[0].key].row
    first?.scrollIntoView({ block: 'center' })
    say(left_out ? `${names.length} keys named. ${left_out === 1 ? 'One line was' : `${left_out} lines were`} left out.` : '')
  }
  find('#use').onclick = () => {
    const x = [...ready, ...kept][choose.selectedIndex]
    take(encode(x.text), choose.selectedIndex < ready.length ? '' : x.name)
  }
  find('#keep').onclick = () => {
    const name = find('p input').value.trim()
    if (!name) return say('Give the list a name first.')
    if (kept.some(x => x.name === name) && !confirm('Replace the list with this name?')) return
    try {
      savedLists(localStorage).keep({ name, text: listText(now()) })
      list()
      choose.selectedIndex = ready.length
      say('Kept here for all your songs.')
    } catch { say('Could not keep this list here. Save a file instead.') }
  }
  find('#save').onclick = () => download(new Blob([listText(now())], { type: 'text/plain' }), `${find('p input').value.trim() || 'Key names'}.txt`)
  find('#open').onclick = () => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.txt,.nam,.text' })
    input.onchange = async () => {
      const file = input.files[0]
      if (!file) return
      if (file.size > LARGEST) return say('That file is too large for a list of keys.')
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        if (panel.open) take(bytes, file.name.replace(/\.[^.]*$/, ''))
      } catch { say('Could not open this file.') }
    }
    input.click()
  }
  const apply = () => {
    const ok = lend(x, [encode(listText(now()))], (ptr, length) => x.app_key_names_set(handle, ptr, length))
    wake()
    if (ok) panel.close()
    else say('Could not name the keys. Unfreeze the track first, or open the names again.')
  }
  find('#apply').onclick = apply
  find('.rows').onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); apply() } }
  find('#close').onclick = () => panel.close()
  // Marked key switches can become styles, so they are kept first.
  find('#styles').onclick = () => { apply(); if (!panel.open) styles() }
  panel.onclose = () => panel.remove()
  list()
  show(names)
  document.body.append(panel)
  panel.showModal()
  rows[key].row.scrollIntoView({ block: 'center' })
  rows[key].name.focus()
  rows[key].name.select()
}
