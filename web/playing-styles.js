// The playing styles of an instrument: a name for each, and what is sent in front of its notes. See docs/design/playing-styles.md.
import { lend, pull } from './wasm.js'

const MOST_STYLES = 64
const MOST_SENDS = 4
/** What a style can send: the kinds as the song has them, with their words, and the numbers of each with the lowest, the highest and the first value. */
export const KINDS = {
  Key: { label: 'Key', numbers: [['key', 0, 127, 24]] },
  Controller: { label: 'Controller', numbers: [['number', 0, 127, 32], ['value', 0, 127, 1]] },
  Program: { label: 'Program', numbers: [['number', 1, 128, 1]], outside: true },
  Channel: { label: 'Channel', numbers: [['number', 1, 16, 1]], outside: true },
}

/** The key a new style starts with: the one above the highest in the list. */
export const nextKey = (styles) => Math.min(127, Math.max(23, ...styles.flatMap((x) => x.sends).map((x) => x.Key?.key ?? 0).filter((x) => x >= 0)) + 1)

/** A list with the styles of `marked` that it does not have yet, by the first key that they send. */
export function withMarked(styles, marked) {
  const key = (style) => style.sends.find((x) => x.Key)?.Key.key
  const known = new Set(styles.map(key))
  return [...styles, ...marked.filter((x) => !known.has(key(x)))].slice(0, MOST_STYLES)
}

/** What a list lacks before it can be kept, or nothing. */
export function fault(styles) {
  for (const [i, { name, sends }] of styles.entries()) {
    const which = `“${name.trim() || `Style ${i + 1}`}”`
    for (const x of sends) {
      const [kind, values] = Object.entries(x)[0]
      for (const [field, low, high] of KINDS[kind].numbers) {
        if (!Number.isInteger(values[field]) || values[field] < low || values[field] > high) return `${which} needs a number from ${low} to ${high} for its ${kind.toLowerCase()}.`
      }
    }
    if (sends.filter((x) => x.Channel).length > 1) return `${which} can have only one channel.`
  }
  return ''
}

/** `keep(on)` remembers whether key switches choose a style while recording. */
export function openPlayingStyles({ exports: x, handle, wake }, keep) {
  if (document.getElementById('playing-styles')) return
  const bytes = pull(x, Uint8Array, (ptr, length) => x.app_playing_styles(handle, ptr, length))
  if (!bytes.length) return
  const { styles: given, lead, from_file: fromFile, marked, keys, outside, played } = JSON.parse(new TextDecoder().decode(bytes))
  let styles = given
  const panel = document.createElement('dialog')
  panel.id = 'playing-styles'
  panel.setAttribute('aria-labelledby', 'playing-styles-title')
  panel.innerHTML = `
    <style>
      #playing-styles { background:var(--field); color:var(--text); border:1px solid var(--detail-rule);
        width:min(620px,90vw); max-height:92vh; font:13px/1.5 system-ui,sans-serif }
      #playing-styles h2 { font-size:16px; margin:0 }
      #playing-styles p { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin:9px 0 }
      #playing-styles :is(input:not([type=checkbox]), button, select) { background:var(--button); color:inherit; font:inherit;
        border:1px solid var(--button-edge); padding:3px 7px; max-width:100%; min-width:0; box-sizing:border-box }
      #playing-styles button:hover { background:var(--button-hover) }
      #playing-styles button:disabled { opacity:.5 }
      #playing-styles .rows { height:min(300px,38vh); overflow-y:auto; border:1px solid var(--detail-rule); padding:4px 8px }
      #playing-styles .rows > div { display:flex; flex-wrap:wrap; align-items:center; gap:6px; padding:6px 0; border-bottom:1px solid var(--detail-rule) }
      #playing-styles .rows > div:last-child { border:0 }
      #playing-styles .rows .number { width:20px; text-align:right }
      #playing-styles .rows .name { flex:1 1 150px }
      #playing-styles .send { display:flex; gap:4px }
      #playing-styles [type=number] { width:62px }
      #playing-styles label { display:flex; align-items:center; gap:6px }
      #playing-styles [type=checkbox] { width:18px; height:18px; margin:0 }
      #playing-styles .break { flex-basis:100%; height:0 }
    </style>
    <h2 id="playing-styles-title">Playing styles</h2>
    <p>What this instrument is sent before notes of each style. Notes without a style get the first one.</p>
    <div class="rows"></div>
    <p><button id="add">Add a style</button><button id="marked">From the key switches</button></p>
    <p><label>Sent before the note, in ms <input type="number" id="lead" min="0" max="50" step="1"></label></p>
    <p><label><input type="checkbox" id="played">While recording, key switches choose the style and are not written as notes</label></p>
    <p><button id="turn">Turn written key switches into styles</button><button id="back">Write the styles as key switches</button></p>
    <p><button id="apply">Apply</button><button id="close">Cancel</button></p>
    <div role="status"></div>`
  const find = (selector) => panel.querySelector(selector)
  const say = (message) => { find('[role=status]').textContent = message }
  const make = (tag, about, ...inside) => {
    const { label, ...rest } = about
    const made = Object.assign(document.createElement(tag), rest)
    if (label) made.setAttribute('aria-label', label)
    made.append(...inside)
    return made
  }

  /** The numbers of one thing that is sent, for changing. */
  function sendRow(style, at, title) {
    const [kind, values] = Object.entries(style.sends[at])[0]
    const kinds = Object.keys(KINDS).filter((x) => outside || !KINDS[x].outside || x === kind)
    const choose = make('select', { label: `What ${title} sends`, onchange: () => {
      style.sends[at] = { [choose.value]: Object.fromEntries(KINDS[choose.value].numbers.map(([field, , , first]) => [field, first])) }
      show()
    } }, ...kinds.map((x) => new Option(KINDS[x].label, x, false, x === kind)))
    const numbers = KINDS[kind].numbers.map(([field, min, max]) => {
      const label = `${KINDS[kind].label}${field === 'value' ? ' value' : ''} of ${title}`
      if (kind === 'Key') {
        const list = make('select', { label, onchange: () => { values.key = Number(list.value) } }, ...keys.map((name, i) => new Option(`${name}  ${i}`, i, false, i === values.key)))
        return list
      }
      const box = make('input', { type: 'number', min, max, value: values[field], label, oninput: () => { values[field] = box.value === '' ? NaN : Number(box.value) } })
      return box
    })
    const remove = make('button', { type: 'button', textContent: '−', label: `Send one thing less for ${title}`, onclick: () => { style.sends.splice(at, 1); show() } })
    return make('span', { className: 'send' }, choose, ...numbers, remove)
  }

  function show() {
    find('.rows').replaceChildren(...styles.map((style, i) => {
      const title = style.name.trim() || `Style ${i + 1}`
      const name = make('input', { className: 'name', maxLength: 64, value: style.name, placeholder: `Style ${i + 1}`, label: `Name of style ${i + 1}`, oninput: () => { style.name = name.value } })
      const held = make('input', { type: 'checkbox', checked: style.held, onchange: () => { style.held = held.checked } })
      const up = make('button', { type: 'button', textContent: 'Up', disabled: i === 0, label: `Move ${title} up`, onclick: () => { styles.splice(i - 1, 0, ...styles.splice(i, 1)); show() } })
      const remove = make('button', { type: 'button', textContent: 'Remove', label: `Remove ${title}`, onclick: () => { styles.splice(i, 1); show() } })
      const more = make('button', { type: 'button', textContent: 'Send more', label: `Send more for ${title}`, disabled: style.sends.length >= MOST_SENDS, onclick: () => { style.sends.push({ Key: { key: 24 } }); show() } })
      return make('div', {}, make('span', { className: 'number', textContent: i + 1 }), name, make('label', {}, held, 'Hold its keys'), up, remove,
        make('span', { className: 'break' }), ...style.sends.map((_, at) => sendRow(style, at, title)), more)
    }))
    find('#add').disabled = styles.length >= MOST_STYLES
    find('#turn').disabled = find('#back').disabled = !styles.length
  }

  find('#add').onclick = () => {
    styles.push({ id: 0, name: '', sends: [{ Key: { key: nextKey(styles) } }], held: false })
    show()
    const name = [...panel.querySelectorAll('.name')].at(-1)
    name.scrollIntoView({ block: 'nearest' })
    name.focus()
  }
  find('#marked').onclick = () => {
    const before = styles.length
    styles = withMarked(styles, structuredClone(marked))
    show()
    const more = styles.length - before
    say(!marked.length ? 'No keys are marked as key switches yet. Mark them in the list Name the keys….' : more ? `${more} ${more === 1 ? 'style' : 'styles'} added.` : 'All key switches are in the list already.')
  }
  /** Hands the list over, and then turns written key switches into styles (1) or styles into key switches (2). */
  function apply(turn) {
    const time = Number(find('#lead').value)
    const wrong = fault(styles) || (time >= 0 && time <= 50 ? '' : 'Styles can be sent 0 to 50 ms before the note.')
    if (wrong) return say(wrong)
    const text = new TextEncoder().encode(JSON.stringify({ styles, lead: time, played: find('#played').checked }))
    const done = lend(x, [text], (ptr, length) => x.app_playing_styles_set(handle, ptr, length, turn))
    wake()
    if (!done) return say('Could not keep the styles. Unfreeze the track first, or open the list again.')
    keep(find('#played').checked)
    if (done === 1) return panel.close()
    // The list is kept, with the numbers that new styles got.
    styles = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, length) => x.app_playing_styles(handle, ptr, length)))).styles
    show()
    say(turn === 1 ? 'The list is kept. This track has no written key switches that belong to it.' : 'The list is kept. No note on this track has a style with a key.')
  }
  find('#turn').onclick = () => apply(1)
  find('#back').onclick = () => apply(2)
  find('#apply').onclick = () => apply(0)
  find('.rows').onkeydown = (event) => { if (event.key === 'Enter' && event.target.matches('input')) { event.preventDefault(); apply(0) } }
  find('#close').onclick = () => panel.close()
  panel.onclose = () => panel.remove()
  find('#lead').value = lead
  find('#played').checked = played
  show()
  if (fromFile && styles.length) say('These come from the file of the instrument. Apply keeps them in the song.')
  document.body.append(panel)
  panel.showModal()
  ;(find('.name') ?? find('#add')).focus()
}
