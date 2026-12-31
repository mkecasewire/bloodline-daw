import { recordSynth, returnSeconds } from './recorder.js'

// The recording panel owns the input device and its measured delay. This dialog only chooses the
// return channels and keeps the same routing for the entire batch.
export async function chooseReturn(rows, { recorder, context, midiOut, delay, settings, remember }) {
  if (!recorder?.opened()) throw Error('Open the synth input in the recording panel first')
  if (recorder.recording()) throw Error('Stop recording first')
  const dialog = document.createElement('dialog')
  dialog.setAttribute('aria-labelledby', 'return-title')
  dialog.style.cssText = 'color:var(--text);background:var(--field);border:1px solid var(--detail-rule);padding:18px;width:min(390px,80vw);font:14px/1.45 system-ui'
  dialog.innerHTML = `
    <strong id="return-title">Record the synth</strong>
    <p></p>
    <label>Audio return <select></select></label>
    <p role="status"></p>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button>Cancel</button><button>Record</button></div>`
  const select = dialog.querySelector('select')
  const [cancel, start] = dialog.querySelectorAll('button')
  const [list, status] = dialog.querySelectorAll('p')
  const total = rows.reduce((n, row) => n + returnSeconds(row, delay), 0)
  list.textContent = rows.map(row => row.name).join(', ')
  status.textContent = 'About ' + Math.ceil(total) + ' seconds, one track at a time. Input delay ' + (delay * 1000).toFixed(1) + ' ms.'
  const count = recorder.inputChannels()
  for (let i = 0; i < count; i++) {
    select.add(new Option('Input ' + (i + 1), String(i)))
    if (i + 1 < count) select.add(new Option('Inputs ' + (i + 1) + ' + ' + (i + 2), [i, i + 1].join(',')))
  }
  select.value = settings.synthChannels ?? '0'
  if (select.selectedIndex < 0) select.selectedIndex = 0
  const controller = new AbortController()
  const signal = controller.signal
  document.body.append(dialog)
  dialog.showModal()
  const close = () => { dialog.close(); dialog.remove() }
  try {
    await new Promise((resolve, reject) => {
      cancel.onclick = () => controller.abort()
      dialog.oncancel = e => { e.preventDefault(); controller.abort() }
      signal.onabort = () => reject(signal.reason)
      start.onclick = () => {
        select.disabled = start.disabled = true
        cancel.textContent = 'Stop'
        context.resume().then(resolve, reject)
      }
    })
    const channels = select.value.split(',').map(Number)
    remember({ synthChannels: select.value })
    let left = total
    return {
      close, signal,
      async record(row) {
        left -= returnSeconds(row, delay)
        const progress = seconds => {
          const text = row.name + ' · ' + Math.ceil(left + seconds) + ' seconds left'
          if (status.textContent !== text) status.textContent = text
        }
        const made = await recordSynth(row, { recorder, midiOut, context, channels, delay, progress, signal })
        status.textContent = 'Keeping ' + row.name + '…'
        return made
      },
    }
  } catch (error) {
    close()
    throw error
  }
}
