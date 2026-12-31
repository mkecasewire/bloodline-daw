// The panel that shows what is in a file of settings, to choose from. What it does is in settings-file.js and main.js.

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
<h2 id="settings-file-title">Bring in settings</h2>
<div data-body></div>
<p role="status"></p>
<div data-buttons></div>`

/**
 * Opens the panel. `rows` are `{ id, name, text, replaces, ticked, equal }`, as `compare` gives them. `left` names what cannot be
 * used. `bring(ids)` takes what is ticked and resolves to what to say; `closed()` runs once the panel is gone.
 */
export function openSettingsFile({ name, made, rows, left, bring, closed }) {
  document.getElementById('settings-file')?.close()
  const panel = document.createElement('dialog')
  panel.id = 'settings-file'
  panel.setAttribute('aria-labelledby', 'settings-file-title')
  panel.innerHTML = markup
  const [body, status, buttons] = ['[data-body]', '[role=status]', '[data-buttons]'].map((one) => panel.querySelector(one))
  let busy = false

  function add(parent, tag, text = '', fields = {}) {
    const node = Object.assign(document.createElement(tag), { textContent: text }, fields)
    parent.append(node)
    return node
  }
  add(body, 'p', `${name}${made ? `, saved on ${new Date(made).toLocaleDateString([], { dateStyle: 'long' })}` : ''}. Choose what to take. Nothing else changes.`)
  const boxes = new Map()
  if (rows.length) {
    const list = add(body, 'ul')
    for (const { id, name: title, text, replaces, ticked, equal } of rows) {
      const label = add(add(list, 'li'), 'label')
      boxes.set(id, add(label, 'input', '', { type: 'checkbox', checked: ticked, disabled: equal }))
      add(label, 'span', title)
      if (text) add(label, 'small', text)
      if (equal || replaces) add(label, 'small', equal ? 'The same as here.' : replaces)
    }
  }
  if (left.length) add(body, 'p', `Left out, because this version cannot use it: ${left.join('; ')}.`)

  const go = add(buttons, 'button', 'Bring in', { type: 'button' })
  go.dataset.main = ''
  go.disabled = ![...boxes.values()].some((box) => !box.disabled)
  const close = add(buttons, 'button', 'Cancel', { type: 'button', onclick: () => panel.close() })
  go.onclick = async () => {
    const ids = [...boxes].filter(([, box]) => box.checked).map(([id]) => id)
    if (!ids.length) return void (status.textContent = 'Choose what to bring in.')
    busy = true
    for (const one of [...boxes.values(), go, close]) one.disabled = true
    status.textContent = 'Bringing it in…'
    let said
    try {
      said = await bring(ids)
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
