import { openMicrophone } from './desktop.js'

// One press owns the microphone, including while the browser is asking permission.
export function createTalkback({ media, second, recording, input, light, report }) {
  let held = null

  function stop() {
    const press = held
    if (!press) return
    held = null
    clearTimeout(press.timer)
    press.release?.()
    press.track?.stop()
    light(false)
  }

  function reason(device, allow) {
    const refusal = second.refusesTalk?.()
    if (refusal) return refusal
    if (!second.available()) return 'Choose an available second output before talking.'
    const armed = input()
    // A browser may call the recording input "default" and also give it a different, concrete id.
    const alias = armed && (!armed.deviceId || ['default', 'communications'].includes(armed.deviceId))
    if (armed && (armed.deviceId === device.deviceId || (armed.groupId && armed.groupId === device.groupId) ||
      (alias && (!armed.groupId || !device.groupId)))) {
      return 'One microphone cannot be used for talking and recording at the same time. Choose another microphone.'
    }
    if (!allow && recording()) return 'Talk is off during recording. You can allow it in Talk to the band.'
  }

  async function start(device, allow) {
    if (held || !device) return
    const problem = reason(device, allow)
    if (problem) return report(problem)
    const press = held = { allow, timer: setTimeout(stop, 5 * 60 * 1000) }
    try {
      const stream = await openMicrophone(media, { audio: { deviceId: { exact: device.deviceId }, channelCount: 1 } })
      const [track] = stream.getAudioTracks()
      if (held !== press) return track.stop()
      press.track = track
      const why = reason(track.getSettings(), allow)
      if (why) throw Error(why)
      if (track.readyState === 'ended') throw Error('The microphone disconnected.')
      track.addEventListener('ended', () => { if (held === press) stop() }, { once: true })
      press.release = second.talk(stream)
      light(true)
    } catch (error) {
      if (held !== press) return
      stop()
      report(`Cannot talk. ${error.message}`)
    }
  }

  return { start, stop, record() { if (!held?.allow) stop() } }
}

/** A microphone choice lasts for this tab. After the dialog closes the same key and light work over the stage. */
export function talkControls({ media, second, recording, input, report, allowDevices, gesture }) {
  const light = document.createElement('output')
  light.style.cssText = 'position:fixed;z-index:3;bottom:44px;left:50%;transform:translateX(-50%);pointer-events:none;background:var(--red);color:var(--white-ink);padding:5px 14px;font:bold 18px system-ui'
  light.textContent = '● Talking'
  const panel = document.createElement('dialog')
  panel.id = 'talkback'
  panel.setAttribute('aria-labelledby', 'talk-title')
  panel.innerHTML = `
    <style>
      #talkback { zoom:var(--size,1); width:min(360px,85vw); padding:16px; background:var(--field);
        border:1px solid var(--detail-rule); color:var(--text); font:13px/1.5 system-ui }
      #talkback h2 { margin:0 0 10px; font-size:17px }
      #talkback :is(select,button) { background:var(--button); color:inherit; border:1px solid var(--button-edge); font:inherit; padding:5px }
      #talkback select { width:100%; margin-bottom:10px }
      #talkback button { cursor:pointer; padding:6px 12px }
      #talkback button:hover { background:var(--button-hover) }
      #talkback .hold { touch-action:none; user-select:none }
      #talkback .hold[aria-pressed=true] { color:var(--white-ink); background:var(--red) }
      #talkback .close { float:right }
    </style>
    <h2 id="talk-title">Talk to the band</h2>
    <label>Microphone for the second output<select></select></label>
    <button class="devices">Show my devices</button>
    <label><input type="checkbox"> Allow Talk during recording</label>
    <p>Hold Talk or Shift + F8. The key works after you close this window, too. Talk stops after five minutes.</p>
    <button class="hold" aria-pressed="false">Hold to talk</button>
    <button class="close">Close</button>
    <div role="status"></div>`
  const choice = panel.querySelector('select')
  const devices = panel.querySelector('.devices')
  const allow = panel.querySelector('input')
  const button = panel.querySelector('.hold')
  const status = panel.querySelector('[role=status]')
  let mics = [], heldBy
  const mic = () => mics.find(device => device.deviceId === choice.value)
  const talk = createTalkback({
    media, second, recording, input,
    light(on) {
      button.setAttribute('aria-pressed', String(on))
      button.textContent = on ? '● Talking' : 'Hold to talk'
      if (on) document.body.append(light)
      else { heldBy = null; light.remove() }
    },
    report(text) {
      heldBy = null
      if (panel.open) status.textContent = text
      else report(text)
    },
  })

  async function list() {
    const selected = choice.value
    mics = (await media.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId && !['default', 'communications'].includes(d.deviceId))
    choice.replaceChildren(new Option('Off', ''), ...mics.map((d, i) => new Option(d.label || `Input ${i + 1}`, d.deviceId)))
    if (mics.some(d => d.deviceId === selected)) choice.value = selected
    const refusal = second.refusesTalk?.()
    choice.disabled = !!refusal
    devices.hidden = !!refusal || !!mics.length
    button.disabled = !!refusal || !mic()
    if (refusal) status.textContent = refusal
  }

  const start = source => {
    if (heldBy != null) return
    heldBy = source
    status.textContent = ''
    return talk.start(mic(), allow.checked)
  }
  devices.onclick = () => allowDevices().then(list).catch(error => { status.textContent = error.message })
  choice.onchange = () => {
    talk.stop()
    button.disabled = !mic()
  }
  allow.onchange = talk.stop
  button.onpointerdown = event => {
    if (event.button !== 0) return
    button.setPointerCapture(event.pointerId)
    start(event.pointerId)
  }
  button.onlostpointercapture = button.onpointercancel = button.onpointerup = event => {
    if (event.pointerId === heldBy) talk.stop()
  }
  panel.querySelector('.close').onclick = () => panel.close()
  panel.onclose = talk.stop
  window.addEventListener('keydown', event => {
    if (!mic() || event.altKey || event.metaKey || event.ctrlKey) return
    if (!(event.shiftKey && event.key === 'F8') && !(event.target === button && [' ', 'Enter'].includes(event.key))) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (!event.repeat) { gesture(); start(event.key) }
  }, true)
  window.addEventListener('keyup', event => {
    if (event.key === heldBy || (heldBy === 'F8' && event.key === 'Shift')) talk.stop()
  }, true)
  window.addEventListener('blur', talk.stop)
  window.addEventListener('pagehide', talk.stop)
  document.addEventListener('visibilitychange', () => { if (document.hidden) talk.stop() })
  return {
    ...talk,
    async show() {
      talk.stop()
      status.textContent = ''
      await list()
      document.body.append(panel)
      panel.showModal()
    },
  }
}
