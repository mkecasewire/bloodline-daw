// The app has already resolved tempo changes and the end of the song. Only a full mix has chapters.
const two = (value) => String(value).padStart(2, '0')

export function chapterTime(seconds, precise = true) {
  const ms = precise ? Math.round(seconds * 1000) : Math.floor(seconds) * 1000
  const s = Math.floor(ms / 1000)
  const time = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(two).join(':')
  return precise ? time + '.' + String(ms % 1000).padStart(3, '0') : time
}

export function chapterText(parts) {
  return parts.map(({ start_s, name }) => chapterTime(start_s, false) + ' ' + name.replace(/[\r\n]+/g, ' ')).join('\n')
}

export async function copyChapters(parts, download, inform) {
  const text = chapterText(parts)
  if (!text) return inform('Name the parts with Shift+M first.')
  return copyText(text, ['Chapter times copied.', 'times', 'Chapters.txt'], download, inform)
}

/** Copies the details of the song for the form of a distributor. */
export const copyDetails = (text, download, inform) => copyText(text, ['Details copied.', 'details', 'Details.txt'], download, inform)

async function copyText(text, [copied, what, file], download, inform) {
  try {
    await navigator.clipboard.writeText(text)
    inform(copied)
  } catch {
    download(new Blob([text], { type: 'text/plain' }), file)
    inform(`The browser could not copy the ${what}. Find ${file} in your downloads.`)
  }
}

// A mix is already in blocks, so keep just two running sums. Use the quietest 400 ms as an estimate of room tone.
function bookLevels(mix, rate) {
  const window = Math.round(rate * 0.4)
  let sum = 0, quiet = Infinity, part = 0, count = 0
  for (const [left, right] of mix.blocks) {
    for (let i = 0; i < left.length; i++) {
      const power = (left[i] ** 2 + right[i] ** 2) / 2
      sum += power
      part += power
      if (++count === window) {
        if (part > 0) quiet = Math.min(quiet, part / window)
        count = part = 0
      }
    }
  }
  return { rms: 10 * Math.log10(sum / mix.frames), noise: 10 * Math.log10(quiet) }
}

// Adjust the private export buffers only. Leaving the second channel at zero lets the stereo meter measure one channel.
export function levelSpeech(mix, rate, goal, measure) {
  const mono = goal === 'mono'
  if (mono) {
    for (const [left, right] of mix.blocks) {
      for (let i = 0; i < left.length; i++) left[i] = (left[i] + right[i]) / 2
      right.fill(0)
    }
  }
  const before = measure(mix, rate)
  const book = goal === 'book'
  const target = book ? -20.5 : mono ? -19 : -16
  const { rms, noise } = book ? bookLevels(mix, rate) : {}
  const level = book ? rms : before.lufs
  const change = Math.min(Number.isFinite(level) ? target - level : 0, (book ? -3.1 : -1) - before.peakDb)
  const gain = 10 ** (change / 20)
  for (const pair of mix.blocks) {
    for (const channel of pair) {
      for (let i = 0; i < channel.length; i++) channel[i] *= gain
    }
  }
  const measured = measure(mix, rate)
  mix.peak = measured.peak
  mix.mono = mono
  const good = book
    ? rms + change >= -23 && rms + change <= -18 && measured.peakDb < -3 && noise + change < -60
    : Math.abs(measured.lufs - target) <= 0.5
  const db = (value) => Number.isFinite(value) ? (value + change).toFixed(1) : 'unknown'
  const result = book
    ? 'Audiobook ' + (good ? 'goal met' : 'goal missed') + '. RMS ' + db(rms) + ' dB, noise ' + db(noise) + ' dB.'
    : (mono ? 'Mono podcast' : 'Podcast') + (good ? ' goal met.' : ' goal missed. Check the peaks and level.')
  return { ...measured, speech: result }
}
