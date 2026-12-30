import { beatSeconds } from './tempo.js'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

/** Describe a saved project without loading it into the app. */
export function summary(json) {
  const { project } = JSON.parse(new TextDecoder().decode(json))
  return { tracks: project.tracks.length, clips: project.clips.length, seconds: lengthOf(project) }
}

/** The length of a saved project in seconds. */
export function lengthOf({ clips, bpm }) {
  // As in Project.length, starts are beats and durations are seconds.
  let seconds = 0
  for (const clip of clips) seconds = Math.max(seconds, beatSeconds(clip.start, bpm) + clip.dur)
  return seconds
}

/** IDs of automatic versions to remove. All times are milliseconds since the epoch. */
export function expiredVersions(versions, now) {
  const expired = []
  const hours = new Set()
  const days = new Set()
  // Fixed UTC boundaries keep the same groups even when pruning every few minutes.
  const candidates = versions.filter((v) => !v.name && now - v.time >= HOUR)
  candidates.sort((a, b) => b.time - a.time || b.id - a.id)
  for (const { id, time } of candidates) {
    const age = now - time
    const seen = age < DAY ? hours : days
    const bucket = Math.floor(time / (age < DAY ? HOUR : DAY))
    if (age >= 30 * DAY || seen.has(bucket)) expired.push(id)
    else seen.add(bucket)
  }
  return expired
}
