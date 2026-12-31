// A copy of the song for somebody else: what it leaves out, and how large it gets.

/** A recording with only the frames of `parts` (the first of each and the one after its last): silent between them. An empty last part preserves a window measured against the original length. */
export function onlyParts(sample, parts) {
  const end = parts[parts.length - 1]
  return {
    ...sample,
    channels: sample.channels.map((channel) => {
      const kept = new Float32Array(Math.min(end, channel.length))
      for (let i = 0; i < parts.length; i += 2) kept.set(channel.subarray(parts[i], parts[i + 1]), parts[i])
      return kept
    }),
  }
}

const counted = (count, one, many = one + 's') => `${count} ${count === 1 ? one : many}`
const time = (seconds) => seconds < 1 ? `${Math.max(1, Math.round(seconds * 1000))} ms` : seconds < 90 ? `${Math.max(1, Math.round(seconds))} s` : `${Math.round(seconds / 60)} min`

/** What goes, a line for each kind, from the numbers of `app_leave_unheard`. */
export function whatGoes([covered, takes, beyond, unused, notes]) {
  return [
    covered && counted(covered, 'original recording', 'original recordings') + ' of covered words',
    takes && counted(takes, 'take') + ' that you did not choose',
    beyond > 0 && `${time(beyond)} of sound outside the parts that clips, cells and instruments play`,
    unused && counted(unused, 'unused recording'),
    notes && counted(notes, 'note') + ' to yourself',
    'The names of your files. Recordings are called Audio 1, Audio 2 and so on',
  ].filter(Boolean)
}

/** What a copy with this song takes, in bytes, without the sound of plugins. */
export function copySize(json) {
  const { samples } = JSON.parse(new TextDecoder().decode(json))
  return samples.reduce((sum, { channels, frames }) => sum + channels * frames * 4, json.length)
}

const megabytes = (bytes) => bytes < 1e5 ? '0.1 MB' : `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`

/** Asks what the copy has in it. `own` and `less` are the JSON of a usual copy and of one without what cannot be heard. */
export function openGiveAway({ own, less, left, save }) {
  if (document.getElementById('give-away')) return
  const panel = document.createElement('dialog')
  panel.id = 'give-away'
  panel.setAttribute('aria-labelledby', 'give-title')
  panel.innerHTML = `
    <style>
      #give-away { zoom:var(--size,1); box-sizing:border-box; width:min(520px,94vw); max-height:92vh; padding:16px; color:var(--text);
        background:var(--field); border:1px solid var(--detail-rule); font:13px/1.5 system-ui,sans-serif }
      #give-away::backdrop { background:#16161650 }
      #give-away h2 { margin:0; font-size:17px }
      #give-away :is(p,ul) { margin:8px 0 } #give-away ul { padding-left:22px }
      #give-away button { color:inherit; background:var(--button); font:inherit; padding:4px 10px; border:1px solid var(--button-edge); cursor:pointer }
      #give-away button:hover { background:var(--button-hover) }
      #give-away :focus-visible { outline:2px solid var(--on-ink); outline-offset:1px }
      #give-away [type=checkbox] { width:20px; height:20px; margin:0 6px 0 0; vertical-align:middle }
      #give-away footer { display:flex; justify-content:flex-end; gap:8px; margin-top:12px }
    </style>
    <h2 id="give-title">Copy for somebody else</h2>
    <p>Whoever opens a copy finds all that is in it, also what you cannot hear.</p>
    <p><label><input type="checkbox" aria-label="Leave out what cannot be heard">Leave out what cannot be heard</label></p>
    <div id="give-list"><p>These go:</p><ul></ul>
      <p>Audio between cuts is silent unless a crossfade, another clip, a cell or an instrument uses it.
        Muted tracks stay. Listen to frozen tracks too. A word may still be in the reverb.</p>
      <p id="give-whole"></p></div>
    <p role="status"></p>
    <p>Your own song stays as it is, and so do copies that you have already sent.</p>
    <footer><button id="give-cancel">Cancel</button><button id="give-save">Save the copy</button></footer>`
  const tick = panel.querySelector('input')
  const find = (id) => panel.querySelector('#' + id)
  panel.querySelector('ul').append(...whatGoes(left).map((text) => Object.assign(document.createElement('li'), { textContent: text + '.' })))
  const whole = left[5]
  find('give-whole').textContent = whole ? `${counted(whole, 'recording stays', 'recordings stay')} whole for a frozen track or an effect. Check the entire recording before you share it.` : ''
  const [before, after] = [own, less].map(copySize).map(megabytes)
  function show() {
    find('give-list').hidden = !tick.checked
    panel.querySelector('[role=status]').textContent = tick.checked ? `Size: ${after} instead of ${before}.` : `Size: ${before}.`
  }
  tick.onchange = show
  find('give-cancel').onclick = () => panel.close()
  find('give-save').onclick = () => {
    panel.close()
    save(tick.checked)
  }
  panel.onclose = () => panel.remove()
  panel.onkeydown = (event) => event.stopPropagation()
  show()
  document.body.append(panel)
  panel.showModal()
}
