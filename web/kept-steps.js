// The undo steps that `web/store.js` keeps beside a saved song, so that undo still works after the page was closed.

/** What ties steps to the bytes of the song that they belong to. It differs if either of them changed in any way. */
export async function sealOf(song, steps) {
  const digest = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const both = new Uint8Array(64)
  both.set(await digest(song))
  both.set(await digest(steps), 32)
  return Array.from(await digest(both), (x) => x.toString(16).padStart(2, '0')).join('')
}

// In localStorage while steps are given to the app: the song. If the app or the page breaks over them, this stays.
const TRYING = 'bloodline.steps-trying'

/** Call it right before steps are given to the app, and what it returns once that went well. */
export function trySteps(song) {
  try { localStorage.setItem(TRYING, song) } catch {}
  return () => { try { localStorage.removeItem(TRYING) } catch {} }
}

/** Whether the page broke over the steps of this song the last time. It says so once: they must be deleted then. */
export function brokeOver(song) {
  try {
    if (localStorage.getItem(TRYING) !== String(song)) return false
    localStorage.removeItem(TRYING)
    return true
  } catch {
    return false
  }
}
