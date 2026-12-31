// "Something went wrong…": a text about a fault that a person reads, changes and hands on by hand. Nothing here sends anything.
// See "When something goes wrong" in docs/architecture.md.
import { browserName } from './problems.js'

const MESSAGES = 10
const ERRORS = 5
const GONE = '…'
const SYSTEMS = ['unknown', 'Windows', 'macOS', 'Linux']

// Words of errors and undo steps that the guide lacks. All other words of a message must be in the guide.
const WORDS = new Set((`a an i abort aborted access an argument array assignment bounds buffer cannot can't closed compile constant context could
  couldn't decode decoding denied detached did didn't divide does doesn't error exceeded expected failed fetch function handle illegal import index
  indirect infinity initialized instantiate integer invalid is isn't iterable json length load loaded maximum memory module nan network not null
  object of operation out overflow parse position properties property quota range read reading recursion refused request response setting signature size
  stack state status storage string supported syntax table timed timeout token type undefined unexpected unknown unreachable value was wasn't wasm
  worker write zero armed arms bypassed cancelled clone disconnected failure interrupted listened malformed tapping truncated unavailable unreadable
  unsupported ungroup unmute unfreeze solo flatten relink`).split(/\s+/))

/** The words of the guide, from its page. A picture in it is no word. */
export const guideWords = (html) => new Set(html.replace(/<[^>]*>/g, ' ').replace(/&[a-z]+;|&#\d+;/g, ' ').toLowerCase().match(/\p{L}+(?:['’]\p{L}+)?/gu))

/** Every text in a project, the longest first: names, words, and whatever else somebody may have typed. */
export function textsOf(project) {
  const found = new Set()
  const look = (value) => {
    if (typeof value === 'string') { if (value.trim() && value.length < 300) found.add(value.trim()) }
    else if (value && typeof value === 'object') for (const inner of Object.values(value)) look(inner)
  }
  look(project)
  return [...found].sort((a, b) => b.length - a.length)
}

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A message without what may be a name: quoted text, the `names` of the song, files, and words that are neither in `words` nor in
 * `kinds`. In a sentence that had one of these, other words with a capital go too, for they can be the rest of the name.
 */
export function withoutNames(text, { names = [], words = new Set(), kinds = [] }) {
  let out = String(text).slice(0, 1000).replace(/“.*”|".*"|‘.*’|`.*`/gs, GONE)
  for (const name of names) {
    if (out.toLowerCase().includes(name.toLowerCase())) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped(name)}(?![\\p{L}\\p{N}])`, 'giu'), GONE)
  }
  // Up to a file, an address or a folder nobody knows where the name begins.
  const file = /[^\s:]+(?:\.[a-z][a-z0-9]{1,11}\b|[\\/@][^\s]*)/gi
  const parts = out.split(/(?<=[.!?:])\s+/).map((sentence) => {
    let last = -1
    for (const found of sentence.matchAll(file)) last = found.index + found[0].length
    if (last >= 0) sentence = GONE + sentence.slice(last)
    const known = []
    sentence = kinds.reduce((rest, kind) => rest.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped(kind)}(?![\\p{L}\\p{N}])`, 'gu'), (word) => `\u0001${String.fromCodePoint(0xe000 + known.push(word) - 1)}`), sentence)
    const allowed = (word) => WORDS.has(word.toLowerCase()) || words.has(word.toLowerCase())
    const word = /[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu
    const pieces = (found) => found.split(/[-_]/).filter(Boolean)
    const fine = (found) => pieces(found).every((piece) => /^\d{1,6}$/.test(piece) || /^\d{1,4}(?:st|nd|rd|th|s|ms|x)$/i.test(piece) || allowed(piece))
    const tainted = sentence.includes(GONE) || (sentence.match(word) ?? []).some((found) => !fine(found))
    // The first word of a sentence has a capital anyway.
    sentence = sentence.replace(word, (found, at) => (fine(found) && !(tainted && at > 0 && /^\p{Lu}/u.test(found)) ? found : GONE))
    return sentence.replace(/\u0001(.)/gu, (_, mark) => known[mark.codePointAt(0) - 0xe000])
  })
  return parts.join(' ').replace(/…(?:[\s,_-]*…)+/g, GONE)
}

function safely(read) {
  try { return read() } catch { return undefined }
}

/** The kind of an error, its words, and the first place in a file of Bloodline that it names. */
export function describeError(error) {
  const name = safely(() => String(error.name)) ?? 'Error'
  const stack = safely(() => String(error.stack)) ?? ''
  const place = stack.match(/[/(]([a-z-]+\.js:\d+:\d+)/)?.[1] ?? stack.match(/([a-z-]+\.wasm)\S*?(:wasm-function\[\d+\])/)?.slice(1).join('') ?? ''
  return { name: /^[A-Za-z]{1,40}$/.test(name) ? name : 'Error', text: (safely(() => String(error.message ?? error)) ?? '').slice(0, 300), place }
}

/**
 * Keeps what the text needs: `app()` gives what `app_fault` wrote, or throws once the app has stopped. While the page is open the last
 * steps are also in `storage` under the number `song()`, as the song itself is, so that they outlive a crash; `last` has them after one.
 */
export function createFaults({ app, song = () => 1, storage = () => localStorage, target = globalThis }) {
  const key = () => `bloodline-fault:${song()}`
  const messages = []
  const errors = []
  let known
  let last

  function add(list, item, most) {
    if (JSON.stringify(list.at(-1)) === JSON.stringify(item)) return
    if (list.push(item) > most) list.shift()
  }
  function now() {
    known = safely(app) ?? known
    return { ...known, messages: [...known?.messages ?? [], ...messages].slice(-MESSAGES), errors }
  }
  const keep = () => safely(() => storage().setItem(key(), JSON.stringify(now())))
  function error(reason) {
    add(errors, describeError(reason), ERRORS)
    keep()
  }
  const caught = (event) => error(event.error ?? event.reason ?? event.message)
  target.addEventListener('error', caught)
  target.addEventListener('unhandledrejection', caught)
  return {
    message: (text) => text && add(messages, text, MESSAGES),
    error, keep, now,
    /** Reads what the page before left behind. */
    recall: () => (last = safely(() => JSON.parse(storage().getItem(key()))) ?? undefined),
    get last() { return last },
    clear: () => safely(() => storage().removeItem(key())),
    close() {
      target.removeEventListener('error', caught)
      target.removeEventListener('unhandledrejection', caught)
    },
  }
}

const list = (title, lines) => (lines?.length ? ['', title, ...lines.map((line) => `- ${line}`)] : [])

/** The text. `facts` are about this computer; `now` and `last` come from `createFaults`. */
export function faultText({ build, agent, system, rate, output, load, gaps }, now, last, about) {
  const clean = (text) => withoutNames(text, { ...about, kinds: now.kinds ?? last?.kinds ?? [] })
  const told = (line) => line !== GONE
  const part = (from, when) => [
    ...list(`Errors${when}:`, from.errors?.map(({ name, text, place }) => [name + (text ? ':' : ''), clean(text), /^[a-z-]+\.(js:\d+:\d+|wasm:wasm-function\[\d+\])$/.test(place) ? `(${place})` : ''].filter(Boolean).join(' '))),
    ...list(`Last messages${when}, oldest first:`, from.messages?.slice(-MESSAGES).map(clean).filter(told)),
    ...list(`Last steps${when}, oldest first:`, from.steps?.slice(-30).map(clean).filter(told)),
  ]
  return [
    'What happened, and what did you expect?', '', '',
    '---',
    `Version: ${/^[a-f0-9]{7,64}$/i.test(build) ? build.slice(0, 12) : 'unknown'}`,
    `Browser: ${browserName(agent)}`,
    `System: ${SYSTEMS[system] ?? SYSTEMS[0]}`,
    `Sound: ${Number.isFinite(rate) && rate > 0 ? `${Math.round(rate)} Hz` : 'unknown rate'}, ${output}`,
    `Load: ${load >= 0 ? `${Math.round(load * 100)}%` : 'unknown'}, gaps: ${gaps >= 0 ? Math.round(gaps) : 'unknown'}`,
    ...now.song ?? last?.song ?? [],
    ...part(now, ''),
    ...last ? part(last, ' before Bloodline closed') : [],
  ].join('\n')
}

/** Shows the text to read, change, copy and save. */
export function openFault(text) {
  if (document.getElementById('fault')) return
  const panel = document.createElement('dialog')
  panel.id = 'fault'
  panel.setAttribute('aria-labelledby', 'fault-title')
  panel.innerHTML = `
    <style>
      #fault { zoom: var(--size, 1); width: min(560px, 92vw); max-height: 92dvh; padding: 16px; box-sizing: border-box; overflow: auto;
        color: var(--text); background: var(--field); border: 1px solid var(--detail-rule); font: 13px/1.45 system-ui, sans-serif }
      #fault::backdrop { background: #16161630 }
      #fault h2 { margin: 0; font-size: 16px }
      #fault p { margin: 10px 0 }
      #fault textarea { display: block; width: 100%; height: min(340px, 45dvh); box-sizing: border-box; padding: 8px; resize: vertical;
        color: var(--text); background: var(--white); border: 1px solid var(--button-edge); font: 12px/1.4 monospace }
      #fault div { display: flex; flex-wrap: wrap; gap: 8px }
      #fault button { padding: 5px 10px; border: 1px solid var(--button-edge); color: var(--text); background: var(--button); font: inherit; cursor: pointer }
      #fault button:hover { background: var(--button-hover) }
      #fault button:last-child { margin-left: auto }
      #fault :focus-visible { outline: 2px solid var(--on-ink); outline-offset: 2px }
    </style>
    <h2 id="fault-title">Something went wrong</h2>
    <p>Bloodline sends nothing by itself. Write above the line what happened, then copy the text or save it, and paste it into a new
      issue of <b>mkecasewire/bloodline-daw</b> on GitHub.</p>
    <p>The names of songs, tracks, clips, files, folders, devices and plugins, the words, the notes and what you typed are left out: … stands
      in their place. Read it all the same before you hand it on, and change what you like.</p>
    <textarea aria-label="Text about the fault" spellcheck="false"></textarea>
    <p role="status"></p>
    <div><button type="button">Copy</button><button type="button">Save as a file</button><button type="button">Close</button></div>
  `
  const area = panel.querySelector('textarea')
  const status = panel.querySelector('[role=status]')
  const [copy, save, close] = panel.querySelectorAll('button')
  area.value = text
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(area.value)
      status.textContent = 'Copied.'
    } catch {
      area.focus()
      area.select()
      status.textContent = 'The browser did not allow it. The text is selected: copy it with Ctrl+C, or Cmd+C on a Mac.'
    }
  }
  save.onclick = () => {
    const url = URL.createObjectURL(new Blob([area.value], { type: 'text/plain' }))
    Object.assign(document.createElement('a'), { href: url, download: 'Bloodline fault.txt' }).click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    status.textContent = 'Saved as “Bloodline fault.txt” in your downloads.'
  }
  close.onclick = () => panel.close()
  const before = document.activeElement
  // The keys of the app stay out of the text.
  panel.addEventListener('keydown', (event) => event.stopPropagation())
  panel.addEventListener('close', () => {
    panel.remove()
    if (before?.isConnected) before.focus({ preventScroll: true })
  })
  document.body.append(panel)
  panel.showModal()
  area.focus()
  area.setSelectionRange(0, 0)
  area.scrollTop = 0
}
