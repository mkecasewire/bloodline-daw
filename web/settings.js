// Settings that belong to this person and browser, not to a project. See "Settings" in docs/architecture.md.

const KEY = 'bloodline-settings'

/** Opens the saved settings. It never throws: without storage, or with damaged data, they last until the page closes. */
export function openSettings(storage = () => localStorage) {
  let values = {}
  try {
    const saved = JSON.parse(storage().getItem(KEY))
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) values = saved
  } catch (error) {
    console.warn('The saved settings could not be read.', error)
  }
  return {
    get: (name) => values[name],

    /** Changes one setting; undefined removes it. */
    set(name, value) {
      values[name] = value
      try {
        storage().setItem(KEY, JSON.stringify(values))
      } catch (error) {
        console.warn('The settings could not be saved.', error)
      }
    },
  }
}
