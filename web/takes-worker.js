// Deletes takes: `cutTakes` writes the parts of a recording that stay one after the other, and its worker does so for the clip jobs.

/** `settings.starts` says where each part begins and `settings.long` how long all are, in seconds. */
export function cutTakes({ settings: { starts, long }, rate, channels }) {
  const frames = Math.round(long * rate)
  const whole = channels.map((data) => {
    const out = new Float32Array(frames * starts.length)
    starts.forEach((start, i) => {
      const from = Math.round(start * rate)
      // The last take may end early. Silence follows it.
      out.set(data.subarray(from, from + frames), i * frames)
    })
    return out
  })
  return { channels: whole, offset: 0, dur: long }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = ({ data }) => {
    try {
      const result = cutTakes(data)
      postMessage(result, result.channels.map((c) => c.buffer))
    } catch (error) { postMessage({ error: error.message }) }
  }
}
