// The page and the printer see only the selected rows, never recording ids or the project file.
import { escape } from './sheet-view.js'
import { pull } from './wasm.js'

export function mixRows({ tracks, lost }, has) {
  const missing = new Set(lost)
  return tracks.map(({ line, effects, recordings, plugins }) => {
    if (recordings.some(id => missing.has(id) || !has(id))) line += ' · missing recording'
    return { line, effects, plugins }
  })
}

const pluginsOf = rows => [...new Set(rows.flatMap(row => row.plugins))]
const describe = ({ line, effects }) => [line, ...effects.map((name, i) => `    ${i + 1}. ${name}`)].join('\n')

export function mixCopy({ title, summary }, rows) {
  const plugins = pluginsOf(rows)
  const head = [summary, ...plugins.map(name => 'Plugin · ' + name)].join('\n')
  const strips = rows.map(describe)
  const text = [title, head, '', ...strips, ''].join('\n')
  const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${escape(title)}</title><style>
body{margin:auto;padding:1em;max-width:62em;font:14px/1.4 system-ui,sans-serif;color:#222;overflow-wrap:anywhere}
h1{font-size:1.5em;margin:0}p{white-space:pre-wrap;margin:0;padding:.3em 0;break-inside:avoid}
p+p{border-top:1px solid #bbb}@media print{body{font-size:10pt;padding:0}}
</style><body><h1>${escape(title)}</h1>${[head, ...strips].map(line => `<p>${escape(line)}</p>`).join('')}</body></html>`
  return { text, page }
}

function printMix(page) {
  const frame = document.createElement('iframe')
  frame.title = 'Mix sheet for printing'
  frame.style.cssText = 'position:fixed;left:-200vw;width:1px;height:1px;border:0'
  frame.onload = () => {
    frame.contentWindow.onafterprint = () => frame.remove()
    frame.contentWindow.print()
  }
  frame.srcdoc = page
  document.body.append(frame)
}

export function openMixSheet({ exports: x, handle }, has, download) {
  const data = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (...out) => x.app_mix_sheet(handle, ...out))))
  const rows = mixRows(data, has)
  const panel = document.createElement('dialog')
  panel.id = 'mix-sheet'
  panel.setAttribute('aria-labelledby', 'mix-title')
  panel.innerHTML = `
    <style>
      #mix-sheet {zoom:var(--size,1);box-sizing:border-box;width:min(820px,94vw);max-height:90vh;padding:16px;
        background:var(--field);color:var(--text);border:1px solid var(--detail-rule);font:13px/1.45 system-ui,sans-serif;overflow-wrap:anywhere}
      #mix-sheet::backdrop {background:#16161650}
      #mix-sheet header, #mix-sheet footer {display:flex;flex-wrap:wrap;align-items:center;gap:6px}
      #mix-sheet h2 {margin:0 auto 0 0;font-size:17px}
      #mix-sheet button {background:var(--button);color:inherit;font:inherit;border:1px solid var(--button-edge);padding:4px 7px;cursor:pointer}
      #mix-sheet button:hover {background:var(--button-hover)}
      #mix-sheet button:disabled {opacity:.5}
      #mix-sheet :focus-visible {outline:2px solid var(--on-ink)}
      #mix-sheet input[type=checkbox] {width:18px;height:18px;margin:0 5px 0 0;vertical-align:middle}
      #mix-sheet section {max-height:48vh;overflow:auto;margin:10px 0}
      #mix-sheet label {display:flex;align-items:baseline;gap:6px;padding:4px 0;border-top:1px solid var(--detail-rule);cursor:pointer}
      #mix-sheet input {flex:none}
      #mix-sheet span {white-space:pre-wrap}
      #mix-sheet output {margin-right:auto}
    </style>
    <header><h2 id="mix-title">Mix as a sheet · ${escape(data.title)}</h2><button>Close</button></header>
    <p>${escape(data.summary)}</p>
    ${data.summary.includes('loudness not measured') ? '<p>For loudness, open LUFS and choose Measure the song. Leave it open and return here.</p>' : ''}
    <details hidden><summary>Plugins</summary><span></span></details>
    <section aria-label="Tracks"></section>
    <footer><button>All</button><button>None</button><output></output><button>Print</button><button>Save as page</button><button>Save as text</button></footer>`
  const list = panel.querySelector('section')
  const boxes = rows.map(row => {
    const label = document.createElement('label')
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = true
    const content = document.createElement('span')
    content.textContent = describe(row)
    label.append(box, content)
    list.append(label)
    return box
  })
  const [close, all, none, print, page, text] = panel.querySelectorAll('button')
  const selected = () => rows.filter((_, i) => boxes[i].checked)
  function update() {
    const included = selected()
    const n = included.length
    const plugins = pluginsOf(included)
    panel.querySelector('details').hidden = !plugins.length
    panel.querySelector('details span').textContent = plugins.join('\n')
    panel.querySelector('output').textContent = `${n} of ${rows.length} selected`
    print.disabled = page.disabled = text.disabled = !n
  }
  list.onchange = update
  for (const button of [all, none]) button.onclick = () => {
    for (const box of boxes) box.checked = button === all
    update()
  }
  print.onclick = () => printMix(mixCopy(data, selected()).page)
  page.onclick = () => download(new Blob([mixCopy(data, selected()).page], { type: 'text/html;charset=utf-8' }), 'Mix sheet.html')
  text.onclick = () => download(new Blob([mixCopy(data, selected()).text], { type: 'text/plain;charset=utf-8' }), 'Mix sheet.txt')
  close.onclick = () => panel.close()
  panel.onclose = () => panel.remove()
  panel.onkeydown = event => event.stopPropagation()
  update()
  document.body.append(panel)
  panel.showModal()
}
