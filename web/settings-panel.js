// The panel that shows what is in a file of settings, to choose from, or what going back would change. What it does is in
// settings-file.js, settings-before.js and main.js.

const markup = `
<style>
  #settings-file { width: min(520px, 92vw); max-height: 88dvh; overflow: auto; box-sizing: border-box; padding: 18px;
    color: var(--text); background: var(--field); border: 1px solid var(--detail-rule); font: 13px/1.45 system-ui, sans-serif }
  #settings-file::backdrop { background: #16161630 }
  #settings-file h2 { margin: 0; font-size: 16px }
  #settings-file p { margin: 10px 0; overflow-wrap: anywhere }
  #settings-file ul { list-style: none; margin: 10px 0; padding: 0; border-block: 1px solid var(--soft-rule) }
  #settings-file li { padding: 6px 2px }
  #settings-file label { display: grid; grid-template-columns: 18px 1fr; gap: 0 10px; overflow-wrap: anywhere }
  #settings-file li > :is(span, small) { display: block }
  #settings-file small { grid-column: 2; font-size: 12px; color: var(--dim-text-ink) }
  #settings-file input { width: 18px; height: 18px; margin: 0 }
  #settings-file [data-buttons] { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px }
  #settings-file button { border: 1px solid var(--button-edge); border-radius: 0; padding: 5px 10px; color: inherit;
    background: var(--button); font: inherit; cursor: pointer }
  #settings-file button:hover { background: var(--button-hover) }
  #settings-file button[data-main] { background: var(--on); border-color: var(--on-edge); color: var(--white-ink) }
  #settings-file :disabled { opacity: .5; cursor: default }
  #settings-file :focus-visible { outline: 2px solid var(--outline); outline-offset: 2px }
</style>
<h2 id="settings-file-title"></h2>
<div data-body></div>
<p role="status"></p>
<div data-buttons></div>`

/**
 * Opens the panel. `rows` are `{ id, name, now, comes, replaces, ticked, equal }`, as `compare` gives them; without `now` a line has
 * only what `replaces` says. `left` names what cannot be used. With `choose` each row has a tick. `run(ids)` does it for those that
 * are ticked and resolves to what to say; `closed()` runs once the panel is gone.
 */
export function openSettingsFile({ title, about, action, working, coming, choose, rows, left, run, closed }) {
  document.getElementById('settings-file')?.close()
  const panel = document.createElement('dialog')
  panel.id = 'settings-file'
  panel.setAttribute('aria-labelledby', 'settings-file-title')
  panel.innerHTML = markup
  panel.querySelector('h2').textContent = title
  const [body, status, buttons] = ['[data-body]', '[role=status]', '[data-buttons]'].map((one) => panel.querySelector(one))
  let busy = false

  function add(parent, tag, text = '', fields = {}) {
    const node = Object.assign(document.createElement(tag), { textContent: text }, fields)
    parent.append(node)
    return node
  }
  add(body, 'p', about)
  const boxes = new Map()
  if (rows.length) {
    const list = add(body, 'ul')
    for (const { id, name, now, comes, replaces, ticked, equal } of rows) {
      const line = add(list, 'li')
      const label = choose ? add(line, 'label') : line
      if (choose) boxes.set(id, add(label, 'input', '', { type: 'checkbox', checked: ticked, disabled: equal }))
      add(label, 'span', name)
      if (now !== undefined) add(label, 'small', `Now: ${now || 'nothing of your own'}`)
      if (equal) add(label, 'small', choose ? 'The same as here.' : 'Stays the same.')
      else if (comes !== undefined) add(label, 'small', `${coming}: ${comes || 'nothing of your own'}`)
      if (replaces) add(label, 'small', replaces)
    }
  }
  if (left.length) add(body, 'p', `Left out, because this version cannot use it: ${left.join('; ')}.`)

  const go = add(buttons, 'button', action, { type: 'button' })
  go.dataset.main = ''
  go.disabled = choose && ![...boxes.values()].some((box) => !box.disabled)
  const close = add(buttons, 'button', 'Cancel', { type: 'button', onclick: () => panel.close() })
  go.onclick = async () => {
    const ids = [...boxes].filter(([, box]) => box.checked).map(([id]) => id)
    if (choose && !ids.length) return void (status.textContent = 'Choose what to bring in.')
    busy = true
    for (const one of [...boxes.values(), go, close]) one.disabled = true
    status.textContent = working
    let said
    try {
      said = await run(ids)
    } catch (error) {
      said = error.message
    }
    busy = false
    status.textContent = said
    go.remove()
    close.disabled = false
    close.textContent = 'Close'
    close.focus()
  }
  if (go.disabled) status.textContent = rows.length ? 'You have all of this already.' : 'There is nothing in it to bring in.'
  // Esc must not leave work behind that nobody sees.
  panel.oncancel = (event) => {
    if (busy) event.preventDefault()
  }
  panel.onclose = () => {
    panel.remove()
    closed?.()
  }
  document.body.append(panel)
  panel.showModal()
  ;(go.disabled ? close : go).focus()
}
