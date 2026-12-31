// The undo steps that `web/store.js` keeps beside a saved song, so that undo still works after the page was closed.

/**
 * What ties steps to the bytes of the song that they belong to. It differs if either of them changed in one place, and most
 * likely if they changed in more. It is made at once, so that the steps can be written together with the song.
 */
export function sealOf(song, steps) {
  let [a, b] = [0x9e3779b9, 0x85ebca6b]
  const mix = (x) => {
    a = Math.imul(a ^ x, 0xcc9e2d51)
    a = (a << 13) | (a >>> 19)
    b = Math.imul(b ^ x, 0x1b873593)
    b = (b << 17) | (b >>> 15)
  }
  for (const bytes of [song, steps]) {
    mix(bytes.length)
    const whole = bytes.length >> 2
    // A list of whole numbers has to begin at a multiple of four.
    const words = bytes.byteOffset % 4 ? new Uint32Array(bytes.slice(0, whole * 4).buffer) : new Uint32Array(bytes.buffer, bytes.byteOffset, whole)
    for (let i = 0; i < whole; i++) mix(words[i])
    for (let i = whole * 4; i < bytes.length; i++) mix(bytes[i])
  }
  return [a, b].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('')
}

// In localStorage for each song, beside what a closing page leaves of it.
const LEFT = 'bloodline.left-steps'
const leftKey = (song) => (song === 1 ? LEFT : `${LEFT}:${song}`)

/**
 * Keeps the steps of a song that a closing page leaves as `json`. That place is small: if not all of them fit, the nearest
 * ones are kept. None at all is no error.
 */
export function leaveSteps(song, json, steps) {
  if (!steps?.length) return
  const all = JSON.parse(new TextDecoder().decode(steps))
  for (const most of [Infinity, 25, 10, 3]) {
    const text = JSON.stringify({ ...all, undos: all.undos.slice(0, most), redos: all.redos.slice(0, most) })
    try {
      localStorage.setItem(leftKey(song), `${sealOf(json, new TextEncoder().encode(text))} ${text}`)
      return
    } catch {}
  }
}

/** The steps that were left with exactly this song, or undefined. */
export function leftSteps(song, json) {
  try {
    const kept = localStorage.getItem(leftKey(song))
    const at = kept.indexOf(' ')
    const steps = new TextEncoder().encode(kept.slice(at + 1))
    if (sealOf(json, steps) === kept.slice(0, at)) return steps
  } catch {}
}

export function dropLeftSteps(song) {
  try { localStorage.removeItem(leftKey(song)) } catch {}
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
