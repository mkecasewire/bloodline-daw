// The theme and the size of the interface. They belong to this person and browser; see "Settings" in docs/architecture.md.

/** The choices, in the order of the preferences. The first three are also the numbers of the themes in `app_appearance`. */
export const THEMES = ['light', 'dark', 'contrast', 'computer']
/** The usual track colours, and those whose neighbours also differ in brightness. */
export const TRACK_SETS = ['usual', 'apart']
export const MOTION = ['computer', 'less', 'full']
export const READY_OWN_KEYS = ['warm-dark', 'cool-light', 'soft-evening', 'stage-black']
export const SIZES = [80, 90, 100, 110, 120, 130, 140, 150]

const presetBases = ['dark', 'light', 'dark', 'contrast']

function fields(text) {
  const parts = text.split(':')
  const [version, base, background, brightness, accent, grid, tracks] = parts
  if (parts.length !== 7 || version !== 'bloodline-theme-1' || !['light', 'dark', 'contrast'].includes(base)) return
  if (![background, accent, grid].every(hex => /^[a-f0-9]{6}$/i.test(hex))) return
  if (!/^-?[0-9]{1,2}$/.test(brightness) || Math.abs(Number(brightness)) > 30) return
  if (!/^[0-9]{1,3}$/.test(tracks) || Number(tracks) > 100) return
  return { base, background, brightness, accent, grid, tracks }
}

/** Whether a text stands for own colours: a ready set, or one to share. */
export const isOwnTheme = (text) => typeof text === 'string' && (READY_OWN_KEYS.includes(text) || !!fields(text))

/** The last eight colours that a person made for a theme, the newest first. */
export const ownColours = (settings) => [settings.get('ownColours') ?? []].flat()
  .filter((c) => Number.isInteger(c) && c >= 0 && c <= 0xffffff).slice(0, 8)

/** Puts the saved choice on the page at once. `onChange` runs after every later change of it, or of the computer's theme. */
export function createAppearance({ settings, root, media, onChange }) {
  const dark = media('(prefers-color-scheme: dark)')
  const contrast = media('(prefers-contrast: more)')
  const reduced = media('(prefers-reduced-motion: reduce)')
  const motion = () => Math.max(0, MOTION.indexOf(settings.get('motion')))
  const wanted = () => Math.max(0, THEMES.indexOf(settings.get('theme')))
  const size = () => (SIZES.includes(settings.get('size')) ? settings.get('size') : 100)
  const ownTheme = () => {
    if (contrast.matches) return ''
    const saved = settings.get('ownTheme')
    return isOwnTheme(saved) ? saved : ''
  }
  function theme() {
    if (contrast.matches) return 2
    const own = ownTheme()
    if (own) return THEMES.indexOf(presetBases[READY_OWN_KEYS.indexOf(own)] ?? fields(own).base)
    return wanted() < 3 ? wanted() : dark.matches ? 1 : 0
  }

  function show() {
    root.dataset.theme = THEMES[theme()]
    root.dataset.motion = (motion() === 0 ? reduced.matches : motion() === 1) ? 'less' : 'full'
    if (ownTheme()) root.dataset.ownTheme = ownTheme()
    else delete root.dataset.ownTheme
    // Without the property the surface is not scaled at all.
    if (size() === 100) root.style.removeProperty('--size')
    else root.style.setProperty('--size', size() / 100)
  }
  function changed() {
    show()
    onChange()
  }
  for (const query of [dark, contrast, reduced]) query.addEventListener('change', changed)
  show()
  return {
    /** The two parts of `app_appearance`. The page and the app use the same motion setting. */
    now: () => [wanted(), theme(), size()],
    motion: () => [motion(), root.dataset.motion === 'less'],
    useMotion(choice) {
      settings.set('motion', MOTION[choice])
      changed()
    },
    /** The active custom theme key or share text, or '' when a standard theme or system high contrast is active. */
    ownTheme,
    /** The argument of `app_track_colours`. */
    trackColours: () => Math.max(0, TRACK_SETS.indexOf(settings.get('trackColours'))),
    useTrackColours(choice) {
      settings.set('trackColours', TRACK_SETS[choice] ?? 'usual')
      changed()
    },
    useTheme(choice) {
      if (choice >= 4 && choice < 4 + READY_OWN_KEYS.length) {
        settings.set('ownTheme', READY_OWN_KEYS[choice - 4])
      } else {
        settings.set('ownTheme', '')
        settings.set('theme', THEMES[choice] ?? 'light')
      }
      changed()
    },
    setOwnTheme(text) {
      if (typeof text !== 'string' || (text && !fields(text))) return false
      settings.set('ownTheme', text)
      changed()
      return true
    },
    useSize(percent) {
      settings.set('size', percent)
      changed()
    },
  }
}

/** Edit a copy of the displayed palette. Only Apply changes the saved choice. */
export function editColours(seed, appearance) {
  const panel = document.createElement('dialog')
  panel.id = 'own-colours'
  panel.setAttribute('aria-labelledby', 'colours-title')
  panel.innerHTML = `
    <style>
      #own-colours { zoom: var(--size, 1); color: var(--text); background: var(--field);
        border: 1px solid var(--detail-rule); font: 13px/1.4 system-ui, sans-serif }
      #own-colours h2 { margin: 0 0 12px; font-size: 16px }
      #own-colours label, #own-colours footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 8px }
      #own-colours input, #own-colours button { color: inherit; background: var(--white); border: 1px solid var(--button-edge); padding: 4px }
      #own-colours input { width: 6em; box-sizing: border-box }
      #own-colours input[name=share] { width: 100%; margin-top: 4px }
      #own-colours button { background: var(--button); padding: 5px 12px }
      #own-colours button:hover { background: var(--button-hover) }
    </style>
    <form>
      <h2 id="colours-title">Your own colours</h2>
      <label>Background <input name="background" type="color"></label>
      <label>Brightness (−30 to 30) <input name="brightness" type="number" min="-30" max="30" required></label>
      <label>Accent <input name="accent" type="color"></label>
      <label>Grid <input name="grid" type="color"></label>
      <label>Track colour strength (0–100%) <input name="tracks" type="number" min="0" max="100" required></label>
      <label for="theme-share">Copy or paste a theme</label>
      <input id="theme-share" name="share" spellcheck="false" required>
      <footer><button type="button">Cancel</button><button>Apply</button></footer>
    </form>`
  const form = panel.querySelector('form')
  const controls = form.elements
  let base
  function load(text) {
    const values = fields(text)
    controls.share.setCustomValidity(values ? '' : 'Paste the complete theme text.')
    if (!values) return
    base = values.base
    for (const key of ['background', 'accent', 'grid']) controls[key].value = '#' + values[key]
    for (const key of ['brightness', 'tracks']) controls[key].value = values[key]
  }
  controls.share.value = seed
  load(seed)
  controls.share.onfocus = () => controls.share.select()
  form.oninput = event => {
    if (event.target === controls.share) return load(controls.share.value.trim())
    const { background, brightness, accent, grid, tracks, share } = controls
    share.setCustomValidity('')
    share.value = brightness.validity.valid && tracks.validity.valid
      ? ['bloodline-theme-1', base, background.value.slice(1), brightness.valueAsNumber, accent.value.slice(1), grid.value.slice(1), tracks.valueAsNumber].join(':')
      : ''
  }
  form.onsubmit = event => {
    event.preventDefault()
    if (appearance.setOwnTheme(controls.share.value.trim())) panel.close()
  }
  form.querySelector('button').onclick = () => panel.close()
  panel.onclose = () => panel.remove()
  document.body.append(panel)
  panel.showModal()
}
