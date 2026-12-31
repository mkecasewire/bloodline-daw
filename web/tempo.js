// The tempo in a saved project: a number, or a list of changes `{ beat, bpm, ramp }`. The app itself reads it in
// session/tempo.blood; this tells how long a song is without opening it.

export function isTempo(bpm) {
  const points = Array.isArray(bpm) ? bpm : [{ bpm }]
  return points.length > 0 && points.every((p) => Number.isFinite(p?.bpm) && p.bpm > 0)
}

/** The second of the song a beat falls on. */
export function beatSeconds(beat, bpm) {
  if (!Array.isArray(bpm)) return beat * 60 / bpm
  let seconds = 0
  for (const [i, { beat: from, bpm: a }] of bpm.entries()) {
    const next = bpm[i + 1]
    const last = !next || beat <= next.beat
    const x = (last ? beat : next.beat) - from
    const rise = next?.ramp ? (next.bpm - a) / (next.beat - from) : 0
    seconds += rise ? 60 / rise * Math.log1p(rise * x / a) : x * 60 / a
    if (last) break
  }
  return seconds
}

/** The second a saved clip ends on. As in Clip.beat_at: notes and recordings that follow the tempo keep their length in beats. */
export const clipEnd = ({ start, dur, tempo }, bpm) => tempo ? beatSeconds(start + dur * tempo / 60, bpm) : beatSeconds(start, bpm) + dur

/** The beat that comes on a second of the song. The reverse of `beatSeconds`. */
export function secondsBeat(seconds, bpm) {
  if (!Array.isArray(bpm)) return seconds * bpm / 60
  for (const [i, { beat, bpm: a }] of bpm.entries()) {
    const next = bpm[i + 1]
    const rest = seconds - beatSeconds(beat, bpm)
    if (next && seconds > beatSeconds(next.beat, bpm)) continue
    const rise = next?.ramp ? (next.bpm - a) / (next.beat - beat) : 0
    return beat + (rise ? a / rise * Math.expm1(rise * rest / 60) : rest * a / 60)
  }
}
