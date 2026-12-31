// Preferences can show the formats side by side even for two editions of the same plugin.
import { pluginNames } from './plugin-tags.js'

function history(settings) {
  const rows = settings?.get('pluginFailureTimes')
  return new Map(Array.isArray(rows) ? rows.filter(row => Array.isArray(row) && typeof row[0] === 'string' &&
    Number.isFinite(row[1]) && row[1] > 0 && row[1] <= 8.64e15) : [])
}

// Record actual failures only. A skipped plugin and a cached scan report can both be months old.
export function rememberFailures(settings, keys, now = Date.now()) {
  if (!settings || !keys.length) return
  const times = history(settings)
  for (const key of keys) {
    times.delete(key)
    times.set(key, now)
  }
  settings.set('pluginFailureTimes', [...times].slice(-4000))
}

export function pluginRows({ plugins, failed }, settings) {
  const times = history(settings)
  const old = settings.get('pluginCrashes')
  const skipped = new Set(Array.isArray(old) ? old.filter(Array.isArray).map(row => row[0]) : [])
  const rows = pluginNames(plugins).map(({ id, name, vendor, instrument }) => ({
    name, vendor, kind: instrument ? 'Instrument' : 'Effect',
    format: /^434C4150[\da-f]{24}$/i.test(id) ? 'CLAP' : 'VST3',
    when: times.get(id), failed: skipped.has(id),
  }))
  for (const { file, why } of failed) rows.push({
    name: file, vendor: '', kind: why,
    format: /\.clap$/i.test(file) ? 'CLAP' : /\.vst3$/i.test(file) ? 'VST3' : 'Unknown',
    when: times.get('file:' + file), failed: true,
  })
  return rows
}

export async function openPluginList(companion, settings) {
  if (!companion?.paired) throw Error('Connect the companion in Preferences to see the list of plugins.')
  const rows = pluginRows(await companion.list(), settings)
  const panel = document.createElement('dialog')
  panel.id = 'plugin-list'
  panel.setAttribute('aria-labelledby', 'plugin-list-title')
  panel.innerHTML = `
    <style>
      #plugin-list {zoom:var(--size,1);width:min(760px,90vw);max-height:85vh;box-sizing:border-box;
        background:var(--field);color:var(--text);border:1px solid var(--detail-rule);font:13px/1.5 system-ui,sans-serif}
      #plugin-list h2 {margin:0;font-size:17px}
      #plugin-list button {float:right;background:var(--button);color:inherit;font:inherit;border:1px solid var(--button-edge);padding:3px 10px}
      #plugin-list table {border-collapse:collapse;width:100%;overflow-wrap:anywhere;text-align:left}
      #plugin-list :is(th,td) {padding:5px;border-bottom:1px solid var(--detail-rule)}
      #plugin-list th {position:sticky;top:0;background:var(--field)}
    </style>
    <button>Close</button><h2 id="plugin-list-title">Plugin list</h2>
    <p>Times are local to this browser. Older failures may have no recorded time.</p>
    <table><thead><tr><th>Plugin</th><th>Maker</th><th>Format</th><th>Kind or problem</th><th>Last failure</th></tr></thead><tbody></tbody></table>`
  const table = panel.querySelector('tbody')
  for (const { name, vendor, format, kind, when, failed } of rows) {
    const row = table.insertRow()
    const last = when ? new Date(when).toLocaleString() : failed ? 'Time unknown' : 'None recorded'
    for (const text of [name, vendor, format, kind, last]) row.insertCell().textContent = text
  }
  if (!rows.length) panel.querySelector('p').textContent = 'No plugins found.'
  panel.querySelector('button').onclick = () => panel.close()
  panel.onclose = () => panel.remove()
  panel.onkeydown = event => event.stopPropagation()
  document.body.append(panel)
  panel.showModal()
}
