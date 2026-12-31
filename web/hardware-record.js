import { wording } from './desktop.js'
import { recordSynth, returnSeconds } from './recorder.js'

// Use the recording panel’s input and delay, with the same return channels for the entire batch.
export async function chooseReturn(rows, { recorder, context, midiOut, delay, settings, inputName, remember }) {
  if (!recorder?.opened()) throw Error('Open the synth input in the recording panel first')
  if (recorder.recording()) throw Error('Stop recording first')
  if (recorder.driver) delay = recorder.latency().total
  const dialog = document.createElement('dialog')
  dialog.setAttribute('aria-labelledby', 'return-title')
  dialog.id = 'synth-return'
  dialog.innerHTML = `
    <style>
      #synth-return { zoom: var(--size, 1); width: min(390px, 80vw); padding: 18px; color: var(--text);
        background: var(--field); border: 1px solid var(--detail-rule); font: 14px/1.45 system-ui, sans-serif }
      #synth-return::backdrop { background: #16161630 }
      #synth-return p { overflow-wrap: anywhere }
      #synth-return :is(select, button) { border: 1px solid var(--button-edge); border-radius: 0; padding: 5px 9px;
        color: inherit; background: var(--white); font: inherit }
      #synth-return button { background: var(--button); cursor: pointer }
      #synth-return button:hover { background: var(--button-hover) }
      #synth-return button.primary { background: var(--on); color: var(--white-ink) }
      #synth-return button:disabled { opacity: .5; cursor: default }
      #synth-return :focus-visible { outline: 2px solid var(--on-ink); outline-offset: 2px }
    </style>
    <strong id="return-title">Record the synth</strong>
    <p></p>
    <label>Audio return <select></select></label>
    <p>${wording('Keep this page in view', 'Keep this window in view')} while recording. If you leave, you can continue from the last bar line.</p>
    <p role="status"></p>
    <button>Measure delay</button>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button>Cancel</button><button class="primary">Record</button></div>`
  const select = dialog.querySelector('select')
  const [measure, cancel, start] = dialog.querySelectorAll('button')
  const list = dialog.querySelector('p')
  const status = dialog.querySelector('[role=status]')
  let measured = Object.hasOwn(settings.delays, inputName)
  const total = () => rows.reduce((n, row) => n + returnSeconds(row, delay), 0)
  list.textContent = rows.map(row => row.name).join(', ')
  function describe() {
    const kind = recorder.driver ? 'Delay reported by the sound driver' : measured ? 'Measured input delay' : 'Estimated input delay'
    status.textContent = 'About ' + Math.ceil(total()) + ' seconds, one track at a time. ' + kind + ' ' + (delay * 1000).toFixed(1) + ' ms.'
    measure.hidden = !!recorder.driver || measured
  }
  describe()
  const count = recorder.inputChannels()
  const names = recorder.channelNames
  for (let i = 0; i < count; i++) {
    select.add(new Option(names?.[i] ?? 'Input ' + (i + 1), String(i)))
    if (i + 1 < count) select.add(new Option(names?.length ? names[i] + ' + ' + names[i + 1] : 'Inputs ' + (i + 1) + ' + ' + (i + 2), [i, i + 1].join(',')))
  }
  select.value = settings.synthChannels ?? '0'
  if (select.selectedIndex < 0) select.selectedIndex = 0
  const controller = new AbortController()
  const signal = controller.signal
  document.body.append(dialog)
  dialog.showModal()
  const close = () => { dialog.close(); dialog.remove() }
  measure.onclick = async () => {
    start.disabled = measure.disabled = true
    status.textContent = 'Measuring delay with a quiet test sound…'
    try {
      await context.resume()
      const seconds = await recorder.measureLatency()
      if (signal.aborted) return
      delay = seconds
      measured = true
      remember({ delays: { ...settings.delays, [inputName]: delay } })
      describe()
    } catch (error) {
      describe()
      status.textContent += ' ' + error.message
    } finally {
      start.disabled = measure.disabled = false
    }
  }
  const ask = () => new Promise((resolve, reject) => {
    signal.throwIfAborted()
    cancel.onclick = () => controller.abort()
    dialog.oncancel = e => { e.preventDefault(); controller.abort() }
    signal.onabort = () => reject(signal.reason)
    start.onclick = () => {
      select.disabled = start.disabled = measure.disabled = true
      measure.hidden = true
      cancel.textContent = 'Stop'
      if (recorder.driver) resolve()
      else context.resume().then(resolve, reject)
    }
  })
  try {
    await ask()
    const channels = select.value.split(',').map(Number)
    remember({ synthChannels: select.value })
    const resume = async (second) => {
      status.textContent = 'Recording paused. Continue from the last bar line (' + second.toFixed(2) + ' s) or stop to discard this batch.'
      start.textContent = 'Continue'
      start.disabled = false
      start.focus()
      await ask()
    }
    let left = total()
    return {
      close, signal,
      async record(row) {
        left -= returnSeconds(row, delay)
        const progress = seconds => {
          const text = row.name + ' · ' + Math.ceil(left + seconds) + ' seconds left'
          if (status.textContent !== text) status.textContent = text
        }
        const made = await recordReturn(row, {
          recorder, midiOut, channels, progress, signal,
          context: recorder.driver?.clock ?? context, delay: recorder.driver ? recorder.latency().total : delay,
        }, resume)
        status.textContent = 'Keeping ' + row.name + '…'
        return made
      },
    }
  } catch (error) {
    close()
    throw error
  }
}

/** Pause on leaving the page, even if the browser stops timers until it comes back. */
export async function recordReturn(row, options, resume, page = document) {
  const { signal } = options
  const kept = []
  let start = row.start
  let heard = false
  let hidden = page.hidden
  const changed = () => { if (page.hidden) hidden = true }
  page.addEventListener('visibilitychange', changed)
  try {
    for (;;) {
      signal.throwIfAborted()
      if (hidden) {
        await resume(start)
        hidden = page.hidden
        continue
      }
      const made = await recordSynth({ ...row, start }, { ...options, heard, paused: () => hidden })
      if (!made.paused) {
        for (const { at, channels } of kept) channels.forEach((data, i) => made.channels[i].set(data, at))
        return made
      }
      const at = Math.round(start * made.rate)
      const end = at + (made.channels[0]?.length ?? 0)
      const next = (row.bars ?? []).findLast(second => second > start && Math.round(second * made.rate) <= end)
      if (next !== undefined) {
        const count = Math.round(next * made.rate) - at
        const channels = made.channels.map(data => data.slice(0, count))
        heard ||= channels.some(data => data.some(value => Math.abs(value) > 1e-5))
        kept.push({ at, channels })
        start = next
      }
    }
  } finally {
    page.removeEventListener('visibilitychange', changed)
  }
}
