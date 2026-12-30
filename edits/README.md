# Offline recording edits

Use the original recording as the source until the new one has been rendered.
A `Recording` holds a rate in Hz (8,000 to 192,000) and two vectors of finite
`f32` samples. An empty right vector denotes mono. A stereo pair has equal lengths.
Positions and durations are in **frames**, and a `Span` includes its start and
excludes its end.

Call `prepare(source, edit)?`, `join_channels(left, right)?` or
`crossfade(first, second, frames, blend)?` to get a plan. It borrows the source
and checks the settings before writing anything. Use `plan.frames()` and
`plan.stereo()` to size the destination. The rate stays the same.

```blood
let plan = edits.prepare(source, .Reverse)?
let left = Vec.filled<f32>(4096, 0.0)
let right = Vec.filled<f32>(4096, 0.0)
let at: u64 = 0
while at < plan.frames() {
    let n = std.num.min(4096, plan.frames() - at)
    let channels = if plan.stereo() { n } else { 0 }
    let ok = plan.render(at, mut left[0..n], mut right[0..channels])
    // On success, pass this block on before reusing the buffers.
    at += n
}
```

Any output range can be rendered first. A wrong position, size or channel layout
returns false without writing. Rendering allocates nothing. Keep only one copy
of the source in memory and stream the result out. Preparation and searches can
read the whole input, so run them off the audio thread.

## Levels and channels

- `.Gain` accepts −120 to +120 dB and allows peaks above unity. `.Invert` flips
  polarity. `.RemoveOffset` subtracts the mean of each channel.
- `.Peak` targets the largest absolute sample at −120 to 0 dBFS. Silence stays
  silent. `.Loudness` targets −70 to 0 LUFS. Both use one gain for both channels
  and never raise a sample above 0 dBFS.
- Loudness uses `meter.Meter`'s BS.1770 gated integrated LUFS, counting mono once.
  No measurable programme (including clips shorter than 400 ms) gives
  `Invalid.NoLoudness`. The 4× true peak, including interpolation past the last
  sample, limits the gain to −1.001 dBTP for rounding room. The target is an
  estimate when changing gain moves sections across the absolute loudness gate.
- `.Swap` exchanges stereo channels. `.Mono` averages left and right.
  `join_channels` pairs two equal-length mono recordings at the same rate.

## Timing and cuts

- `.Fade` multiplies independent entry and exit envelopes. Choose linear,
  smoothstep or quarter-sine. Zero frames skips that fade. One frame sets the
  endpoint to zero. Longer fades reach both endpoints.
- `crossfade` overlaps one or more frames at matching rate and channel count.
  The result has the combined length minus the overlap. A one-frame overlap
  uses the midpoint. Use `.Level` for correlated audio, including a signal with
  itself. `.Power` uses sine and cosine for unrelated material and can boost
  correlated sounds.
- `silence` finds quiet runs where neither side exceeds the dBFS threshold.
  It applies the minimum length before keeping room on each side of the sound.
  Use `.Keep` on `cuts.keep` for the outer trim. An entirely quiet recording
  returns no span. `cuts.gaps` are interior ranges to omit or split around.
  `crossing` searches within the given radius for a boundary where both sides
  cross or touch zero, with adjacent samples at or below the ceiling.
- `.Insert` adds silence, `.Delete` removes the span and `.Repeat` inserts
  `extra` copies immediately after it. No overlap changes the frame count.
  Each new seam ramps to zero and back over 1 ms per side. The two samples
  touching the seam differ by **zero**. With a constant full-scale input the
  largest adjacent ramp step is 1/8 at 8 kHz, smaller at higher rates. Very
  short repeats can be attenuated throughout. Removing only an end creates no
  internal seam. Deleting the entire recording produces zero output frames.

An empty input, non-finite samples, invalid rate, channel layout, level or span,
and overflowing frame counts give `Invalid` before a plan is returned.
