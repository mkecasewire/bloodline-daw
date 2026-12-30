// The theme and the size of the interface. They belong to this person and browser; see "Settings" in docs/architecture.md.

/** The choices, in the order of the preferences. The first three are also the numbers of the themes in `app_appearance`. */
export const THEMES = ['light', 'dark', 'contrast', 'computer']
export const SIZES = [80, 90, 100, 110, 120, 130, 140, 150]

/** Puts the saved choice on the page at once. `onChange` runs after every later change of it, or of the computer's theme. */
export function createAppearance({ settings, root, media, onChange }) {
  const dark = media('(prefers-color-scheme: dark)')
  const contrast = media('(prefers-contrast: more)')
  const wanted = () => Math.max(0, THEMES.indexOf(settings.get('theme')))
  const size = () => (SIZES.includes(settings.get('size')) ? settings.get('size') : 100)
  const theme = () => (wanted() < 3 ? wanted() : contrast.matches ? 2 : dark.matches ? 1 : 0)

  function show() {
    root.dataset.theme = THEMES[theme()]
    // Without the property the surface is not scaled at all.
    if (size() === 100) root.style.removeProperty('--size')
    else root.style.setProperty('--size', size() / 100)
  }
  function changed() {
    show()
    onChange()
  }
  for (const query of [dark, contrast]) query.addEventListener('change', changed)
  show()
  return {
    /** The arguments of `app_appearance`: the choice, the theme shown and the size in percent. */
    now: () => [wanted(), theme(), size()],
    useTheme(choice) {
      settings.set('theme', THEMES[choice])
      changed()
    },
    useSize(percent) {
      settings.set('size', percent)
      changed()
    },
  }
}
