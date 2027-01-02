// The recorder plays three quiet sweeps in the first two seconds. Measure the room after their echoes have died away.
import { wording } from './desktop.js'
import { findDelay } from './recorder.js'
import { toEars } from './to-ears.js'

// Power at one frequency over one second (Goertzel).
function tone(data, hz) {
  const factor = 2 * Math.cos(2 * Math.PI * hz / data.length)
  let a = 0, b = 0
  for (const sample of data) {
    const next = sample + factor * a - b
    b = a
    a = next
  }
  return 2 * (a * a + b * b - factor * a * b) / data.length ** 2
}

function levels(samples, rate) {
  const quiet = samples.subarray(3 * rate, 4 * rate)
  const power = quiet.reduce((sum, x) => sum + x * x, 0) / quiet.length
  const hum = Math.max(...[50, 60].map(hz => tone(quiet, hz) + tone(quiet, 2 * hz)))
  const peak = samples.subarray(4 * rate).reduce((p, x) => Math.max(p, Math.abs(x)), 0)
  return { peak, hum: hum > 1e-6 && hum > power * 0.15, noisy: power - hum > 1e-4 }
}

/** Each finding has an action, and a command if the app can do it. */
export function checkMicrophone({ channels, rate, settings }) {
  const results = channels.map(channel => levels(channel, rate))
  const peak = Math.max(...results.map(side => side.peak))
  const findings = []
  if (peak < 0.03) findings.push(['Too quiet. Move closer or raise the gain on the microphone.'])
  if (peak >= 0.9) findings.push(['Too loud. Turn down the input gain on the device before recording.'])
  if (results.length === 2 && peak >= 0.03 && results.some(side => side.peak < peak / 32)) {
    const side = results[0].peak === peak ? 'left' : 'right'
    findings.push(['Only the ' + side + ' side has a clear signal.', 'Record the ' + side + ' input in mono'])
  }
  if (results.some(side => side.hum)) findings.push([
    'There is a hum. Move the cable away from power supplies or try a low cut for a voice.',
    'Cut below 80 Hz on the armed track',
  ])
  if (results.some(side => side.noisy)) findings.push(['The room sounds noisy. Move away from fans or close a window.'])
  if (settings.echoCancellation) findings.push(['Echo cancellation is on. Turn it off in the device settings or change inputs.'])
  if (settings.noiseSuppression) findings.push(['Noise suppression is on. Turn it off in the device settings or change inputs.'])
  if (findDelay(channels, rate) !== null) findings.push([
    'The microphone heard the test sound. Turn down the headphones or use closed headphones instead of speakers.',
  ])
  return { peak, findings }
}

export function openMicCheck(context, recorder, track, route, inputName, runCommand) {
  if (document.getElementById('mic-check')) return
  const panel = document.createElement('dialog')
  panel.id = 'mic-check'
  panel.setAttribute('aria-labelledby', 'mic-heading')
  panel.innerHTML = `
    <style>
      #mic-check { zoom: var(--size, 1); width: min(420px, 90vw); box-sizing: border-box; padding: 18px;
        background: var(--field); color: var(--text); border: 1px solid var(--detail-rule); font: 13px/1.5 system-ui, sans-serif }
      #mic-check::backdrop { background: #16161630 }
      #mic-check header, #mic-check footer { display: flex; gap: 8px; align-items: center; flex-wrap: wrap }
      #mic-check h2 { margin: 0 auto 0 0; font-size: 17px }
      #mic-check p { overflow-wrap: anywhere }
      #mic-check button { color: inherit; background: var(--button); font: inherit; cursor: pointer;
        border: 1px solid var(--button-edge); padding: 5px 9px }
      #mic-check button:hover { background: var(--button-hover) }
      #mic-check button:focus-visible { outline: 2px solid var(--on-ink); outline-offset: 2px }
      #mic-check button.primary { background: var(--on); color: var(--white-ink) }
      #mic-check [role=status] { margin: 14px 0; font-weight: 600 }
      #mic-check li { margin: 7px 0 }
      #mic-check li button { display: block; margin: 5px 0 }
    </style>
    <header><h2 id="mic-heading">Check microphone</h2><button>Close</button></header>
    <p></p>
    <div role="status"></div>
    <ul></ul>
    <footer></footer>
    <small>Only on this computer. Listen once or close to discard the check.</small>
  `
  const text = panel.querySelector('p')
  const status = panel.querySelector('[role=status]')
  const list = panel.querySelector('ul')
  const buttons = panel.querySelector('footer')
  const abort = new AbortController()
  let clock, recording, source

  function close() {
    abort.abort()
    clearInterval(clock)
    recording = null
    source?.stop()
    panel.close()
    panel.remove()
    removeEventListener('pagehide', close)
  }

  function action(label, onclick, parent = buttons) {
    const button = document.createElement('button')
    button.textContent = label
    button.onclick = onclick ?? (() => { close(); runCommand(label) })
    parent.append(button)
    return button
  }

  function listen() {
    const buffer = context.createBuffer(recording.length, recording[0].length, context.sampleRate)
    recording.forEach((channel, i) => buffer.copyToChannel(channel, i))
    recording = null
    source = context.createBufferSource()
    source.buffer = buffer
    source.connect(toEars(context))
    source.onended = () => {
      source.disconnect()
      source = null
      if (!abort.signal.aborted) ready()
    }
    source.start()
    buttons.replaceChildren()
    action('Stop listening', () => source.stop())
  }

  async function start() {
    buttons.replaceChildren()
    list.replaceChildren()
    recording = null
    const from = context.currentTime + 0.2
    let previous
    const advance = () => {
      const elapsed = Math.max(0, Math.floor(context.currentTime - from))
      if (previous === elapsed) return
      previous = elapsed
      status.textContent = elapsed < 4 ? 'Stay quiet for ' + (4 - elapsed) + ' seconds.'
        : elapsed < 10 ? 'Sing or play your loudest now. ' + (10 - elapsed) + ' seconds left.' : 'Checking the sound…'
    }
    advance()
    clock = setInterval(advance, 100)
    try {
      const sample = await recorder.checkInput(route.channels, abort.signal)
      if (abort.signal.aborted) return
      const { findings, peak } = checkMicrophone(sample)
      const level = peak > 0 ? 'Peak ' + Math.round(20 * Math.log10(peak)) + ' dBFS.' : 'No signal.'
      status.textContent = level + (findings.length ? ' Try these changes.' : ' The microphone sounds ready.')
      for (const [message, command] of findings) {
        const item = document.createElement('li')
        item.textContent = message
        if (command) action(command, null, item)
        list.append(item)
      }
      recording = sample.channels
    } catch (error) {
      status.textContent = error.message
    } finally {
      clearInterval(clock)
      if (!abort.signal.aborted) ready()
    }
  }

  function ready() {
    buttons.replaceChildren()
    if (recording) action('Listen once', listen)
    action('Start 10 seconds', start).className = 'primary'
    action('Choose microphone')
  }

  if (!track) {
    text.textContent = 'Press ● on an audio track and choose its microphone. Then open this check again.'
  } else if (!recorder?.opened()) {
    text.textContent = wording('The microphone is not open. Allow microphone access in your browser and system settings, then try again.', 'Allow microphone access in your privacy settings, then try again.')
    action('Try opening the microphone again')
  } else if (!route) {
    text.textContent = 'This device does not offer the selected input. Pick another one in the Recording panel.'
    action('Choose microphone')
  } else {
    text.textContent = inputName + ' · Input ' + route.channels.map(c => c + 1).join(' + ')
    status.textContent = 'Wear headphones. Stay quiet through three soft test sounds, then sing or play your loudest when asked.'
    ready()
  }
  panel.querySelector('button').onclick = close
  panel.oncancel = close
  panel.onclose = () => { if (panel.isConnected) close() }
  addEventListener('pagehide', close)
  document.body.append(panel)
  panel.showModal()
}
