// Audition recordings under the ruler without seeking the engine or taking the whole song into memory.
import { earsReady, toEars } from './to-ears.js'

const LENGTH = 0.1, FADE = 0.008, LEVEL = 0.45

function fade(time, span) {
  if (!span) return 1
  const square = span >= 2_000_000
  const progress = Math.min(1, time / (square ? span - 2_000_000 : Math.abs(span)))
  return square ? progress * progress : span < 0 ? Math.sin(progress * Math.PI / 2) : progress
}

// Track rows precede their children in the plan. Include the group faders and Main once each.
function recordings(plan, track) {
  const levels = []
  levels[plan[8]] = { left: plan[7], right: plan[7], chosen: !track }
  for (let i = 0, row = 20; i < plan[8]; i++, row += 6) {
    const parent = levels[plan[row + 5]]
    const level = plan[row + 3] ? plan[row + 1] : 0
    const angle = (plan[row + 2] + 1) * Math.PI / 4
    levels[i] = {
      left: parent.left * level * Math.SQRT2 * Math.cos(angle),
      right: parent.right * level * Math.SQRT2 * Math.sin(angle),
      chosen: parent.chosen || plan[row] === track,
    }
  }
  const clips = []
  const first = 20 + 6 * (plan[8] + plan[9]) + plan[10] + plan[11] + 4 * plan[12]
  for (let i = 0, row = first; i < plan[15]; i++, row += 9) {
    const [index, id, start, offset, duration, gain, rise, fall, speed] = plan.subarray(row, row + 9)
    const { left, right, chosen } = levels[index]
    if (chosen && (left || right)) clips.push({ id, start, offset, end: start + duration, gain, rise, fall, speed, left, right })
  }
  return clips
}

async function mix(clip, from, rate, channels, store, load) {
  const a = Math.max(0, Math.ceil((clip.start - from) * rate))
  const b = Math.min(channels[0].length, Math.ceil((clip.end - from) * rate))
  if (a >= b) return
  const time = Math.max(0, clip.offset + (from + a / rate - clip.start) * clip.speed)
  const info = await store.sampleInfo(clip.id)
  const first = info ? Math.floor(time * info.rate) : 0
  // Processed recordings live outside the sample store. Long originals are read by range.
  const sample = info
    ? await store.sampleRange(clip.id, first, Math.ceil((b - a) * clip.speed * info.rate / rate) + 2)
    : await load(clip.id)
  if (!sample) return
  const [l, r = l] = sample.channels
  for (let i = a; i < b; i++) {
    const t = from + i / rate
    const gain = clip.gain * fade(t - clip.start, clip.rise) * fade(clip.end - t, clip.fall)
    const p = (time + (i - a) / rate * clip.speed) * sample.rate - first
    const j = Math.floor(p), f = p - j
    channels[0][i] += gain * clip.left * ((1 - f) * (l[j] ?? 0) + f * (l[j + 1] ?? 0))
    channels[1][i] += gain * clip.right * ((1 - f) * (r[j] ?? 0) + f * (r[j + 1] ?? 0))
  }
}

// Join the tail to the beginning. A looping source resumes just past the overlapped part.
function join(data, overlap) {
  const end = data.length - overlap
  for (let i = 0; i < overlap; i++) {
    const f = i / overlap
    data[end + i] = data[end + i] * (1 - f) + data[i] * f
  }
}

/** The same centred piece plays forward whichever way the pointer came. A key plays it only once. */
export function createScrub({ context, readPlan, store, load, recording, report }) {
  let session, voice

  function fadeOut() {
    if (!voice) return
    const { ctx, source, gain, start, end } = voice
    voice = null
    const now = ctx.currentTime
    const level = LEVEL * Math.max(0, Math.min(1, (now - start) / FADE, (end - now) / FADE))
    gain.cancelScheduledValues(now)
    gain.setValueAtTime(level, now)
    gain.linearRampToValueAtTime(0, now + FADE)
    source.stop(now + FADE)
  }

  function stop() {
    session = null
    fadeOut()
  }

  function begin(track, once = false) {
    session = null
    if (recording()) return stop()
    session = { clips: recordings(readPlan(), track), once, from: 0, until: Infinity }
  }

  function sound(ctx, channels, once) {
    const source = ctx.createBufferSource()
    const frames = channels[0].length
    source.buffer = ctx.createBuffer(2, frames, ctx.sampleRate)
    const overlap = Math.round(FADE * ctx.sampleRate)
    channels.forEach((data, i) => {
      if (!once) join(data, overlap)
      source.buffer.copyToChannel(data, i)
    })
    source.loop = !once
    source.loopStart = overlap / ctx.sampleRate
    const envelope = ctx.createGain()
    source.connect(envelope)
    envelope.connect(toEars(ctx))
    source.onended = () => {
      source.disconnect()
      envelope.disconnect()
      if (voice?.source === source) voice = null
    }
    fadeOut()
    const start = ctx.currentTime
    const end = once ? start + source.buffer.duration : Infinity
    const { gain } = envelope
    gain.setValueAtTime(0, start)
    gain.linearRampToValueAtTime(LEVEL, start + FADE)
    if (once) {
      gain.setValueAtTime(LEVEL, end - FADE)
      gain.linearRampToValueAtTime(0, end)
    }
    voice = { ctx, source, gain, start, end }
    source.start(start)
  }

  async function move(at) {
    const mine = session
    if (!mine) return
    mine.next = at
    // One read at a time. If the pointer moves faster than the disk, skip intermediate positions.
    if (mine.busy) return
    mine.busy = true
    try {
      const ctx = context()
      await earsReady(ctx)
      while (mine === session && mine.next !== undefined) {
        const from = Math.max(0, mine.next - LENGTH / 2)
        mine.next = undefined
        const channels = [0, 1].map(() => new Float32Array(Math.round(ctx.sampleRate * LENGTH)))
        const clips = mine.clips.filter(c => c.start >= mine.from - 0.0001 && c.end <= mine.until + 0.0001
          && c.start < from + LENGTH && c.end > from)
        await Promise.all(clips.map(c => mix(c, from, ctx.sampleRate, channels, store, load)))
        if (session !== mine) return
        if (recording()) return stop()
        sound(ctx, channels, mine.once)
        if (mine.once) { session = null; return }
        // Give each crossfade time to finish, even with a high-rate pointer.
        await new Promise(resolve => setTimeout(resolve, FADE * 1000))
      }
    } catch (error) {
      if (session === mine) {
        stop()
        report(error.message || 'Could not listen along the ruler.')
      }
    } finally {
      mine.busy = false
    }
  }

  return {
    stop,
    request(effect, value) {
      switch (effect) {
        case 13690: return begin(value)
        case 13691: return move(value)
        case 13692: return stop()
        case 13693: begin(0, true); return move(value)
        case 13694: if (session) session.from = value; break
        case 13695: if (session) session.until = value; break
      }
    },
  }
}
