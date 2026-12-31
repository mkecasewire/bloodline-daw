// Who wrote, played and sang the song: the panel, and the credit sheet as text, as a table and to print.
import { lend, pull } from './wasm.js'

const KEY = 'bloodline-credit-names'
const MOST = 200

/** The names typed on this computer, newest first. They stay in this browser. */
export function typedNames(storage) {
  const list = () => {
    try {
      const names = JSON.parse(storage.getItem(KEY))
      return Array.isArray(names) ? names.filter(name => typeof name === 'string' && name) : []
    } catch { return [] }
  }
  return {
    list,
    add(name) {
      const text = name.trim()
      if (!text) return
      // Without storage the names are only not offered again.
      try { storage.setItem(KEY, JSON.stringify([text, ...list().filter(x => x !== text)].slice(0, MOST))) } catch {}
    },
    forget() { try { storage.removeItem(KEY) } catch {} },
  }
}

const joined = (...texts) => [...new Set(texts.flatMap(text => text.split(',')).map(text => text.trim()).filter(Boolean))].join(', ')
const shareText = share => String(Math.round(share * 100) / 100)

/** Everybody with a name once, as { name, did, share }. */
export function creditedPeople(people) {
  const all = new Map()
  for (const row of people) {
    const name = row.name.trim()
    if (!name) continue
    const x = all.get(name) ?? { played: '', share: null }
    for (const key of ['wrote', 'produced', 'sang', 'mixed']) x[key] ||= row[key]
    x.played = joined(x.played, row.played)
    if (row.share != null) x.share = (x.share ?? 0) + row.share
    all.set(name, x)
  }
  return Array.from(all, ([name, x]) => ({
    name, share: x.share,
    did: [x.wrote && 'wrote', x.produced && 'produced', x.sang && 'sang', x.played && `played ${x.played}`, x.mixed && 'mixed'].filter(Boolean).join(', '),
  }))
}

/** What to say about the shares, or nothing if they add up or nobody has one. Thirds may miss a little. */
export function shareNote(people) {
  const shares = people.map(x => x.share).filter(share => share != null)
  const sum = shares.reduce((a, b) => a + b, 0)
  return !shares.length || Math.abs(sum - 100) < 0.05 ? '' : `The shares of the writing add up to ${shareText(sum)}%, not 100%.`
}

const compact = code => code.replace(/[\s.-]/g, '').toUpperCase()

/** What to say about codes that do not have the form of one. */
export function codeNote({ isrc, iswc }) {
  const notes = []
  if (isrc.trim() && !/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc.replace(/[ -]/g, '').toUpperCase())) notes.push('An ISRC has twelve characters, such as NL-A1B-26-00001. This one is left out of the files.')
  if (iswc.trim() && !/^T\d{10}$/.test(compact(iswc))) notes.push('An ISWC is a T with ten digits, such as T-034.524.680-1.')
  return notes.join(' ')
}

/** The sheet as { title, artist, people, facts: [label, text], samples }. */
export function creditSheet({ title, credits }) {
  return {
    title: title || 'Untitled', artist: credits.artist.trim(), people: creditedPeople(credits.people),
    facts: [['ISRC', credits.isrc], ['ISWC', credits.iswc], ['Copyright', credits.copyright]].filter(([, text]) => text.trim()),
    samples: credits.samples.filter(({ name, licence }) => name.trim() || licence.trim()),
  }
}

export function sheetText(sheet) {
  const parts = [[sheet.title, ...(sheet.artist ? [`Artist: ${sheet.artist}`] : [])]]
  if (sheet.people.length) parts.push(sheet.people.map(({ name, did, share }) =>
    name + (did && `: ${did}`) + (share == null ? '' : ` (${shareText(share)}% of the writing)`)))
  if (sheet.facts.length) parts.push(sheet.facts.map(([label, text]) => `${label}: ${text}`))
  if (sheet.samples.length) parts.push(['Samples', ...sheet.samples.map(({ name, licence }) => (name || 'Unnamed') + (licence && `: ${licence}`))])
  return parts.map(lines => lines.join('\n')).join('\n\n') + '\n'
}

/** The sheet as a table for a spreadsheet. A text that a spreadsheet would take for a formula gets an apostrophe in front. */
export function sheetCsv(sheet) {
  const cell = value => {
    const text = /^\s*[=+\-@]/.test(value) ? `'${value}` : String(value)
    return /[",\r\n;]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
  }
  const rows = [
    ['Kind', 'Name', 'Details', 'Share of the writing (%)'], ['Title', sheet.title, '', ''],
    ...(sheet.artist ? [['Artist', sheet.artist, '', '']] : []),
    ...sheet.people.map(({ name, did, share }) => ['Person', name, did, share == null ? '' : shareText(share)]),
    ...sheet.facts.map(([label, text]) => [label, text, '', '']),
    ...sheet.samples.map(({ name, licence }) => ['Sample', name, licence, '']),
  ]
  // The mark in front tells a spreadsheet that this is UTF-8.
  return '\ufeff' + rows.map(row => row.map(cell).join(',') + '\r\n').join('')
}

/** What a page that plays the song may show if the person ticks it: no shares, codes or samples. Null if there is nothing. */
export function pageCredits(credits) {
  const people = creditedPeople(credits.people).map(({ name, did }) => ({ name, did }))
  const [artist, copyright] = [credits.artist.trim(), credits.copyright.trim()]
  return people.length || artist || copyright ? { artist, people, copyright } : null
}

/** Fills an empty document with the sheet. Names only become text. */
export function sheetPage(doc, sheet) {
  const add = (parent, tag, text = '') => {
    const el = doc.createElement(tag)
    el.textContent = text
    parent.append(el)
    return el
  }
  const table = (heads, rows) => {
    const el = add(doc.body, 'table')
    const head = add(add(el, 'thead'), 'tr')
    for (const text of heads) add(head, 'th', text)
    const body = add(el, 'tbody')
    for (const row of rows) {
      const tr = add(body, 'tr')
      for (const text of row) add(tr, 'td', text)
    }
  }
  doc.title = `${sheet.title} credits`
  add(doc.head, 'style', `@page { margin: 20mm }
    body { margin: 0; font: 11pt/1.5 system-ui, sans-serif; color: #111; overflow-wrap: anywhere }
    h1 { font-size: 20pt; line-height: 1.2; margin: 0 } h2 { font-size: 12pt; margin: 8mm 0 0; break-after: avoid } p { margin: 1mm 0 0 }
    table { width: 100%; border-collapse: collapse; margin-top: 2mm } th { text-align: left; font-size: 9pt }
    td, th { border-bottom: 1px solid #aaa; padding: 1.5mm 4mm 1.5mm 0; vertical-align: top } tr { break-inside: avoid }`)
  add(doc.body, 'h1', sheet.title)
  if (sheet.artist) add(doc.body, 'p', sheet.artist)
  if (sheet.people.length) {
    add(doc.body, 'h2', 'Credits')
    const shares = sheet.people.some(({ share }) => share != null)
    table(['Name', 'What they did', ...(shares ? ['Share of the writing'] : [])],
      sheet.people.map(({ name, did, share }) => [name, did, ...(shares ? [share == null ? '' : `${shareText(share)}%`] : [])]))
  }
  if (sheet.facts.length) {
    add(doc.body, 'h2', 'Codes and rights')
    for (const [label, text] of sheet.facts) add(doc.body, 'p', `${label}: ${text}`)
  }
  if (sheet.samples.length) {
    add(doc.body, 'h2', 'Samples')
    table(['Sample', 'Licence'], sheet.samples.map(({ name, licence }) => [name, licence]))
  }
}

// A document of its own keeps the app off the paper.
function printSheet(sheet) {
  const frame = document.createElement('iframe')
  frame.title = 'Credit sheet for printing'
  frame.style.cssText = 'position:fixed;left:-200vw;top:0;width:1px;height:1px;border:0'
  document.body.append(frame)
  sheetPage(frame.contentDocument, sheet)
  frame.contentWindow.onafterprint = () => frame.remove()
  frame.contentWindow.print()
}

/** The credits of a song in the app, as { title, credits, tracks, samples }. */
export const readCredits = ({ exports: x, handle }) =>
  JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, length) => x.app_credits(handle, ptr, length))))

export function openCredits(ui, download, storage = localStorage) {
  if (document.getElementById('credits-panel')) return
  const { exports: x, handle } = ui
  const { title, credits, tracks, samples } = readCredits(ui)
  const typed = typedNames(storage)
  const panel = document.createElement('dialog')
  panel.id = 'credits-panel'
  panel.setAttribute('aria-labelledby', 'credits-title')
  panel.innerHTML = `
    <style>
      #credits-panel { zoom:var(--size,1); box-sizing:border-box; width:min(820px,94vw); max-height:92vh; padding:16px; color:var(--text);
        background:var(--field); border:1px solid var(--detail-rule); font:13px/1.5 system-ui,sans-serif }
      #credits-panel::backdrop { background:#16161650 }
      #credits-panel h2 { margin:0 auto 0 0; font-size:17px }
      #credits-panel h3 { margin:0 auto 0 0; font-size:13px }
      #credits-panel p { margin:6px 0 }
      #credits-panel :is(input,button) { color:inherit; background:var(--white); font:inherit; padding:4px 7px;
        border:1px solid var(--button-edge); max-width:100%; box-sizing:border-box }
      #credits-panel button { background:var(--button); cursor:pointer }
      #credits-panel button:hover { background:var(--button-hover) }
      #credits-panel :focus-visible { outline:2px solid var(--on-ink); outline-offset:1px }
      #credits-panel [type=checkbox] { width:20px; height:20px; margin:0; vertical-align:middle }
      #credits-panel .row { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin:8px 0 }
      #credits-panel .fields { display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:8px }
      #credits-panel .fields input { display:block; width:100% }
      #credits-panel section { border-top:1px solid var(--detail-rule); margin-top:12px; padding-top:4px }
      #credits-panel .rows { overflow-x:auto }
      #credits-panel table { width:100%; border-collapse:collapse; text-align:left }
      #credits-panel :is(td,th) { padding:3px 6px 3px 2px; font-weight:400 }
      #credits-panel td input:not([type]) { width:100%; min-width:120px }
      #credits-panel [type=number] { width:76px }
    </style>
    <header class="row"><h2 id="credits-title">Credits</h2><button id="close">Close</button></header>
    <div class="fields">
      <label>Artist<input id="artist" maxlength="100" list="credit-names" autocomplete="off"></label>
      <label>ISRC (recording)<input id="isrc" maxlength="100" autocomplete="off"></label>
      <label>ISWC (composition)<input id="iswc" maxlength="100" autocomplete="off"></label>
      <label>Copyright line<input id="copyright" maxlength="100" autocomplete="off"></label>
    </div>
    <section><div class="row"><h3>People</h3><button id="from-tracks">Add the tracks</button><button id="add-person">Add a person</button></div>
      <div class="rows"><table id="people"><thead><tr><th>Name</th><th>Wrote</th><th>Share %</th><th>Produced</th><th>Sang</th><th>Mixed</th><th>Played</th><th></th></tr></thead><tbody></tbody></table></div>
    </section>
    <section><div class="row"><h3>Samples</h3><button id="from-song">Add the recordings in use</button><button id="add-sample">Add a sample</button></div>
      <div class="rows"><table id="samples"><thead><tr><th>Sample</th><th>Licence</th><th></th></tr></thead><tbody></tbody></table></div>
    </section>
    <section><div class="row"><h3>Credit sheet</h3><button id="copy">Copy as text</button><button id="print">Print…</button><button id="csv">Save as CSV</button></div>
      <p>A row without a name stays off the sheet. Files you export hold the artist, those who wrote and the ISRC.</p>
      <p><label><input type="checkbox" id="in-copies"> Keep the credits in “Save a copy” and in a song you share as a file</label></p>
      <p><button id="forget">Forget the names typed on this computer</button></p>
    </section>
    <div role="status"></div>
    <datalist id="credit-names"></datalist>`
  const find = id => panel.querySelector('#' + id)
  const [people, songs] = ['people', 'samples'].map(id => find(id).tBodies[0])
  let touched = false
  const say = text => { panel.querySelector('[role=status]').textContent = text }

  function offer() {
    const names = typed.list()
    find('credit-names').replaceChildren(...names.map(name => new Option('', name)))
    // It keeps its room: the first name comes as a button is pressed, which must not move away then.
    find('forget').parentElement.style.visibility = names.length ? '' : 'hidden'
  }

  function field(label, value, type) {
    const el = document.createElement('input')
    el.setAttribute('aria-label', label)
    if (type) el.type = type
    if (type === 'checkbox') el.checked = value
    else {
      el.value = value
      el.autocomplete = 'off'
      if (!type) el.maxLength = 100
    }
    return el
  }

  function addRow(body, fields, what) {
    const row = body.insertRow()
    for (const el of Object.values(fields)) row.insertCell().append(el)
    const remove = document.createElement('button')
    remove.textContent = '×'
    remove.setAttribute('aria-label', `Remove this ${what}`)
    remove.onclick = () => {
      const next = (row.nextElementSibling ?? row.previousElementSibling)?.querySelector('input') ?? find(what === 'person' ? 'add-person' : 'add-sample')
      row.remove()
      next.focus()
      changed()
    }
    row.insertCell().append(remove)
    row.fields = fields
    body.closest('.rows').hidden = false
    return fields.name
  }

  function person({ name = '', wrote = false, share = null, produced = false, sang = false, mixed = false, played = '' } = {}) {
    const fields = {
      name: field('Name', name), wrote: field('Wrote', wrote, 'checkbox'), share: field('Share of the writing in percent', share ?? '', 'number'),
      produced: field('Produced', produced, 'checkbox'), sang: field('Sang', sang, 'checkbox'), mixed: field('Mixed', mixed, 'checkbox'), played: field('Played', played),
    }
    fields.name.setAttribute('list', 'credit-names')
    fields.name.className = 'name'
    Object.assign(fields.share, { min: 0, max: 100, step: 'any' })
    // Only who wrote can have a share of it.
    fields.share.addEventListener('input', () => { if (fields.share.value) fields.wrote.checked = true })
    fields.wrote.addEventListener('input', () => { if (!fields.wrote.checked) fields.share.value = '' })
    return addRow(people, fields, 'person')
  }
  const sample = ({ name = '', licence = '' } = {}) => addRow(songs, { name: field('Sample', name), licence: field('Licence', licence) }, 'sample')

  const now = () => ({
    artist: find('artist').value, isrc: find('isrc').value, iswc: find('iswc').value, copyright: find('copyright').value, in_copies: find('in-copies').checked,
    people: Array.from(people.rows, ({ fields: f }) => ({
      name: f.name.value, wrote: f.wrote.checked, produced: f.produced.checked, sang: f.sang.checked, mixed: f.mixed.checked, played: f.played.value,
      share: f.share.value === '' ? null : Math.min(100, Math.max(0, f.share.valueAsNumber)),
    })),
    samples: Array.from(songs.rows, ({ fields: f }) => ({ name: f.name.value, licence: f.licence.value })),
  })
  const sheet = () => creditSheet({ title, credits: now() })

  function tell() {
    const all = now()
    say([shareNote(all.people), codeNote(all)].filter(Boolean).join(' '))
    for (const body of [people, songs]) body.closest('.rows').hidden = !body.rows.length
  }
  function changed() {
    touched = true
    tell()
  }

  for (const key of ['artist', 'isrc', 'iswc', 'copyright']) find(key).value = credits[key]
  find('in-copies').checked = credits.in_copies
  credits.people.forEach(person)
  credits.samples.forEach(sample)
  panel.addEventListener('input', changed)
  panel.addEventListener('change', ({ target }) => {
    if (target.id !== 'artist' && target.className !== 'name') return
    typed.add(target.value)
    offer()
  })
  find('add-person').onclick = () => person().focus()
  find('add-sample').onclick = () => sample().focus()
  const missing = (names, there) => names.filter(name => !there.some(text => text.split(',').some(part => part.trim().toLowerCase() === name.trim().toLowerCase()) || text === name))
  find('from-tracks').onclick = () => {
    const more = missing(tracks, now().people.map(({ played }) => played))
    more.forEach(played => person({ played }))
    if (more.length) changed()
    else say(tracks.length ? 'Every track is in the list.' : 'No track plays anything yet.')
  }
  find('from-song').onclick = () => {
    const more = missing(samples, now().samples.map(({ name }) => name))
    more.forEach(name => sample({ name }))
    if (more.length) changed()
    else say(samples.length ? 'Every recording in use is in the list.' : 'The song uses no recordings yet.')
  }
  find('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(sheetText(sheet()))
      say('Copied.')
    } catch { say('The browser did not allow copying. Print the sheet or save it as CSV.') }
  }
  find('print').onclick = () => printSheet(sheet())
  find('csv').onclick = () => download(new Blob([sheetCsv(sheet())], { type: 'text/csv' }), `${(title || 'Song').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')} credits.csv`)
  find('forget').onclick = () => {
    typed.forget()
    offer()
    say('The names are forgotten. Those in your songs stay.')
    find('close').focus()
  }
  // Closing in any way keeps what was typed, as one step to undo.
  function close() {
    if (touched) {
      const ok = lend(x, [new TextEncoder().encode(JSON.stringify(now()))], (ptr, length) => x.app_credits_set(handle, ptr, length))
      ui.wake()
      if (!ok) return say('The credits could not be kept. The song holds up to 200 people and 200 samples.')
    }
    panel.close()
  }
  find('close').onclick = close
  panel.oncancel = event => {
    event.preventDefault()
    close()
  }
  panel.onclose = () => panel.remove()
  panel.onkeydown = event => event.stopPropagation()
  offer()
  tell()
  document.body.append(panel)
  panel.showModal()
}
