// A groove is a small list of hits. It can travel without any of the song or its recordings.
import { toEars } from './to-ears.js'
import { lend, pull } from './wasm.js'

const KEY = 'bloodline-grooves'

export function savedGrooves(storage) {
  const list = () => JSON.parse(storage.getItem(KEY) ?? '[]')
  return {
    list,
    keep(groove) {
      storage.setItem(KEY, JSON.stringify([groove, ...list().filter(x => x.name !== groove.name)]))
    },
  }
}

// A short burst of high noise. Use the same sound for every step so that only the accents change.
export function playHats(ctx, hits) {
  const sound = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.085), ctx.sampleRate)
  const data = sound.getChannelData(0)
  let last = 0
  for (let i = 0; i < data.length; i++) {
    const noise = Math.random() - 0.5
    data[i] = (noise - last) * 0.35 * Math.exp(-6 * i / data.length)
    last = noise
  }
  const at = ctx.currentTime + 0.01
  const sources = hits.map(({ beat, strength }) => {
    const source = ctx.createBufferSource()
    const gain = ctx.createGain()
    gain.gain.value = strength
    source.buffer = sound
    source.connect(gain)
    gain.connect(toEars(ctx))
    source.start(at + beat)
    return source
  })
  return () => sources.forEach(source => source.stop())
}

export function createGrooves(audio, download, status) {
  let stop
  return ({ exports: x, handle, wake }, action) => {
    stop?.()
    stop = null
    if (!action) return
    const hats = action === 1
    const bytes = pull(x, Uint8Array, (ptr, length) => x.app_groove(handle, Number(hats), ptr, length))
    if (!bytes.length) return status('Wait for the hits, or choose a different groove.')
    const value = JSON.parse(new TextDecoder().decode(bytes))
    if (hats) {
      audio.resume()
      stop = playHats(audio.context(), value)
      return
    }
    openGrooves(value, download, bytes => {
      const ok = lend(x, [bytes], (ptr, length) => x.app_groove_open(handle, ptr, length))
      if (ok) wake()
      return ok
    })
  }
}

function openGrooves(current, download, use) {
  if (document.getElementById('grooves')) return
  const panel = document.createElement('dialog')
  panel.id = 'grooves'
  panel.setAttribute('aria-labelledby', 'grooves-title')
  panel.innerHTML = `
    <style>
      #grooves { background:var(--field); color:var(--text); border:1px solid var(--detail-rule);
        width:min(400px,85vw); font:13px/1.5 system-ui,sans-serif }
      #grooves h2 { font-size:16px; margin:0 }
      #grooves p { display:flex; flex-wrap:wrap; gap:8px }
      #grooves :is(input, button, select) { background:var(--button); color:inherit; font:inherit;
        border:1px solid var(--button-edge); padding:5px 9px; max-width:100% }
      #grooves button:hover { background:var(--button-hover) }
      #grooves input, #grooves select { flex:1; min-width:0 }
    </style>
    <h2 id="grooves-title">Keep this feel</h2>
    <p><input aria-label="Groove name" maxlength="64"><button id="keep">Keep here</button><button id="save">Save file</button></p>
    <p><select aria-label="Saved grooves"></select><button id="use">Try saved groove</button></p>
    <p><button id="open">Open file…</button><button id="close">Close</button></p>
    <div role="status"></div>`
  const find = selector => panel.querySelector(selector)
  const name = find('input')
  name.value = current.name.slice(0, 64)
  const saved = find('select')
  const say = message => { find('[role=status]').textContent = message }
  let rows = []
  function list() {
    try {
      rows = savedGrooves(localStorage).list()
      saved.replaceChildren(...rows.map(x => new Option(x.name)))
    } catch { say('Could not open saved grooves. You can still use files.') }
    find('#use').disabled = !rows.length
  }
  function named(work) {
    if (!name.value.trim()) return say('Give the groove a name first.')
    work({ ...current, name: name.value.trim() })
  }
  function take(bytes) {
    if (use(bytes)) panel.close()
    else say('Could not read this groove.')
  }
  find('#keep').onclick = () => named(x => {
    if (rows.some(row => row.name === x.name) && !confirm('Replace the groove with this name?')) return
    try {
      savedGrooves(localStorage).keep(x)
      list()
      say('Kept in this browser for all your songs.')
    } catch { say('Could not keep this groove here. Save a file instead.') }
  })
  find('#save').onclick = () => named(x => download(new Blob([JSON.stringify(x)], { type: 'application/json' }), x.name + '.bloodgroove'))
  find('#use').onclick = () => take(new TextEncoder().encode(JSON.stringify(rows[saved.selectedIndex])))
  find('#open').onclick = () => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.bloodgroove' })
    input.onchange = async () => {
      const file = input.files[0]
      if (!file) return
      if (file.size > 65536) return say('That file is too large for a groove.')
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        if (panel.open) take(bytes)
      } catch { say('Could not open this file.') }
    }
    input.click()
  }
  find('#close').onclick = () => panel.close()
  panel.onclose = () => panel.remove()
  list()
  document.body.append(panel)
  panel.showModal()
}
