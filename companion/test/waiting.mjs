// Waiting for the companion, for check.mjs and clap.mjs.

/** Collects what the companion prints. The answer gives all codes for pairing so far. A code may arrive in pieces. */
export function codesOf(stream) {
  let text = ''
  stream.setEncoding('utf8').on('data', (part) => (text += part))
  return () => [...text.matchAll(/code (\d{6})/g)].map((found) => found[1])
}

/** Fails if this takes longer than the companion lets a plugin save its settings. */
export async function inTime(answer, what) {
  let timer
  const late = new Promise((_, reject) => (timer = setTimeout(reject, 90_000, new Error(`No answer in time: ${what}`))))
  await Promise.race([answer, late]).finally(() => clearTimeout(timer))
}
