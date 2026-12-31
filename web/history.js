import { beatSeconds } from './tempo.js'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

/** Describe a saved project without loading it into the app. */
export function summary(json) {
  const { project } = JSON.parse(new TextDecoder().decode(json))
  const { tracks, clips, bpm } = project
  // As in Project.length, starts are beats and durations are seconds.
  let seconds = 0
  for (const clip of clips) seconds = Math.max(seconds, beatSeconds(clip.start, bpm) + clip.dur)
  return { tracks: tracks.length, clips: clips.length, seconds }
}

/**
 * IDs of automatic versions to remove. All times are milliseconds since the epoch. The age of a version from a backup counts
 * from `since`, when it was brought back.
 */
export function expiredVersions(versions, now) {
  const expired = []
  const hours = new Set()
  const days = new Set()
  // Fixed UTC boundaries keep the same groups even when pruning every few minutes.
  const candidates = versions.filter((v) => !v.name && now - (v.since ?? v.time) >= HOUR)
  candidates.sort((a, b) => b.time - a.time || b.id - a.id)
  for (const { id, time, since } of candidates) {
    const age = now - (since ?? time)
    const seen = age < DAY ? hours : days
    const bucket = Math.floor(time / (age < DAY ? HOUR : DAY))
    if (age >= 30 * DAY || seen.has(bucket)) expired.push(id)
    else seen.add(bucket)
  }
  return expired
}
