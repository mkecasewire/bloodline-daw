// Limit the archive before decoding. Stored WAVs are uncompressed, but resampling can grow them.
export const MAX_BYTES = 128 * 1024 * 1024

export function checkSize(bytes) {
  if (bytes > MAX_BYTES) throw Error('This file is too large for the player (128 MiB maximum).')
}

export function address(path, base) {
  const url = new URL(path, base)
  if (!['https:', 'http:'].includes(url.protocol) || url.origin !== new URL(base).origin ||
      url.username || url.password || !url.pathname.toLowerCase().endsWith('.bloodline')) {
    throw Error('Choose a .bloodline file on this site.')
  }
  return url
}

export async function download(url, signal, get = fetch) {
  const response = await get(url, {
    signal, mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
  })
  if (!response.ok || !response.body) throw Error('Could not download this project.')
  const reader = response.body.getReader()
  const parts = []
  let size = 0
  try {
    checkSize(Number(response.headers.get('Content-Length')))
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return new Blob(parts)
      size += value.byteLength
      checkSize(size)
      parts.push(value)
    }
  } finally {
    await reader.cancel()
  }
}

export function checkAudio(metadata, samples) {
  for (const { id, rate, channels, frames } of metadata) {
    const audio = samples.get(id)
    if (audio?.rate !== rate || audio.channels.length !== channels ||
        audio.channels.some((data) => data.length !== frames || !data.every(Number.isFinite))) {
      throw Error('Audio is missing, damaged or does not match this project.')
    }
  }
}
