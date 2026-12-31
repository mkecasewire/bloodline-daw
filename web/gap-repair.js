// Blend the two surviving sides of a short dropout. Reflection starts and ends
// on the actual boundary samples, including on a non-zero crossing. A longer
// loss is left in place with 5 ms fades on either side.
export function repairGaps({ channels, rate, offset, dur, settings: { gaps } }) {
  const start = Math.round(offset * rate)
  const count = Math.min(channels[0].length - start, Math.ceil(dur * rate - 1e-6))
  const ranges = []
  for (let i = 0; i < gaps.length; i += 2) {
    const a = Math.max(0, Math.round(gaps[i] * rate) - start)
    const b = Math.min(count, Math.round((gaps[i] + gaps[i + 1]) * rate) - start)
    if (b > a) ranges.push([a, b])
  }
  if (!ranges.length) throw Error('This clip has no recording gaps.')
  ranges.sort((a, b) => a[0] - b[0])
  const merged = []
  for (const [a, b] of ranges) {
    const last = merged.at(-1)
    if (last && a <= last[1]) last[1] = Math.max(last[1], b)
    else merged.push([a, b])
  }
  const output = channels.map(channel => {
    const data = channel.slice(start, start + count)
    for (const [i, [a, b]] of merged.entries()) {
      const n = b - a
      const left = merged[i - 1]?.[1] ?? 0
      const right = merged[i + 1]?.[0] ?? count
      if (n <= Math.round(rate * 0.03)) {
        for (let j = 0; j < n; j++) {
          const weight = 0.5 - 0.5 * Math.cos(Math.PI * (j + 1) / (n + 1))
          const before = a === left ? 0 : data[Math.max(left, a - 1 - j)]
          const after = b === right ? 0 : data[Math.min(right - 1, b + n - 1 - j)]
          data[a + j] = before + (after - before) * weight
        }
      } else {
        const fade = Math.round(rate * 0.005)
        const rise = Math.min(fade, right - b)
        const fall = Math.min(fade, a - left)
        for (let j = 0; j < fall; j++) data[a - 1 - j] *= j / fall
        for (let j = 0; j < rise; j++) data[b + j] *= j / rise
      }
    }
    return data
  })
  return { channels: output, offset: 0, dur: Math.min(dur, count / rate) }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = ({ data }) => {
    try {
      const result = repairGaps(data)
      postMessage(result, result.channels.map(c => c.buffer))
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
