// File previews have their own route to the speakers, independent of the song.
import { earsReady, toEars } from './to-ears.js'
import { LONG_SECONDS } from './uploads.js'

const FADE = 0.005

/** Reads at most one file at a time, retaining only the selected file, and a long one only once it is played. Zero clears the selection. A sample with `loop` repeats, and
 * its `phase()`, if it has one, says at which second of it to begin. */
export function createPreview({ context, store, report, onState }) {
  let selected = 0
  let loading = false
  let buffer = null
  let loop = false
  let phase = () => 0
  let wanted = false
  let active = null
  let nextStart = 0
  let volume = null
  let home = null
  let level = 1

  function output() {
    // The output may have been replaced since.
    if (home !== context()) {
      home = context()
      volume = home.createGain()
      // Also for a device of which the second output has other channels.
      volume.channelCount = 2
      volume.channelCountMode = 'explicit'
      if (level !== 1) volume.gain.value = level
    }
    return volume
  }

  function stop() {
    wanted = false
    if (!active) return
    const { source, gain, start, fade, end, timer } = active
    active = null
    clearInterval(timer)
    const now = context().currentTime
    // Keep continuity even when the user interrupts a fade or a scheduled start.
    const level = Math.max(0, Math.min(1, (now - start) / fade, (end - now) / fade))
    gain.cancelScheduledValues(now)
    gain.setValueAtTime(level, now)
    nextStart = Math.max(now, Math.min(end, now + FADE))
    gain.linearRampToValueAtTime(0, nextStart)
    source.stop(nextStart)
    onState(selected, 0, false)
  }

  function begin() {
    const ctx = context()
    const waiting = earsReady(ctx)
    if (waiting) return void waiting.then(() => { if (wanted && buffer && !active) begin() })
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = loop
    const envelope = ctx.createGain()
    source.connect(envelope)
    envelope.connect(output())
    // Asked for each time, or the silence after a far too loud file would stay.
    volume.connect(toEars(ctx))
    const { gain } = envelope
    const start = Math.max(ctx.currentTime, nextStart)
    const end = loop ? Infinity : start + buffer.duration
    const fade = Math.min(FADE, buffer.duration / 2)
    gain.setValueAtTime(0, start)
    gain.linearRampToValueAtTime(1, start + fade)
    if (!loop) {
      gain.setValueAtTime(1, end - fade)
      gain.linearRampToValueAtTime(0, end)
    }
    source.onended = () => {
      source.disconnect()
      envelope.disconnect()
      if (active?.source !== source) return
      clearInterval(active.timer)
      active = null
      wanted = false
      onState(selected, 0, false)
    }
    const from = phase()
    source.start(start, from)
    const timer = setInterval(() => onState(selected, from + Math.max(0, ctx.currentTime - start), true), 40)
    active = { source, gain, start, fade, end, timer }
    onState(selected, 0, true)
  }

  async function load() {
    if (loading || buffer) return
    loading = true
    try {
      while (selected) {
        const id = selected
        try {
          // An hour takes over 1 GB. Most files are selected and never played.
          const info = !wanted && store.sampleInfo ? await store.sampleInfo(id) : undefined
          if (id !== selected) continue
          if (!wanted && info && info.frames > LONG_SECONDS * info.rate) break
          const sample = await store.sample(id)
          if (id !== selected) continue
          if (!sample) throw Error('the file is missing from storage')
          const { channels, rate } = sample
          const audio = context().createBuffer(channels.length, channels[0].length, rate)
          channels.forEach((data, i) => audio.copyToChannel(data, i))
          buffer = audio
          loop = !!sample.loop
          phase = sample.phase ?? (() => 0)
          if (wanted) begin()
        } catch (error) {
          if (id !== selected) continue
          wanted = false
          onState(id, 0, false)
          report(`Could not preview this file: ${error.message}.`)
        }
        break
      }
    } finally {
      loading = false
    }
  }

  return {
    select(id) {
      if (id === selected) return
      stop()
      selected = id
      buffer = null
      if (id) return load()
    },
    play() {
      if (!selected) return
      stop()
      wanted = true
      if (buffer) begin()
      else return load()
    },
    stop,
    volume(value) {
      output().gain.setTargetAtTime(value, context().currentTime, FADE)
      level = value
    },
  }
}
