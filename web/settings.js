// Settings that belong to this person and browser, not to a project. See "Settings" in docs/architecture.md.

const KEY = 'bloodline-settings'

/**
 * Opens the saved settings. It never throws: without storage, or with damaged data, they last until the page closes. `full` is
 * called when there is no room for a change, once until one is stored again.
 */
export function openSettings(storage = () => localStorage, full = () => {}) {
  let told = false
  let values = {}
  try {
    const saved = JSON.parse(storage().getItem(KEY))
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) values = saved
  } catch (error) {
    console.warn('The saved settings could not be read.', error)
  }
  return {
    get: (name) => values[name],

    /** Changes one setting; undefined removes it. False if it only lasts until the page closes. */
    set(name, value) {
      values[name] = value
      try {
        storage().setItem(KEY, JSON.stringify(values))
        told = false
        return true
      } catch (error) {
        if (error?.name === 'QuotaExceededError' && !told) {
          told = true
          full()
        }
        console.warn('The settings could not be saved.', error)
        return false
      }
    },
  }
}
