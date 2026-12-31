# Offline mastering

Call `master.render(left, right, rate, target, amount, piece)` on a worker with
the finished mix. For audio stored in separate buffers, call
`master.render_pieces(pieces, rate, target, amount, piece)` with a list of
`master.Piece { left, right }` in playback order. Use an empty right channel
for mono. The meter measures mono played equally through both speakers.
The result has the original channel count, frame count and sample rate.

The function returns `.None` for inconsistent channels, nonfinite samples or
invalid settings. Rates run from 8 to 192 kHz. The last argument is a positive
processing block size in frames, capped internally at 4096. Piece boundaries
never restart the filters. The whole recording must fit in memory. The chain
works on a stereo copy and uses another pair of buffers when limiting.
It leaves the input untouched for undo or comparison.

## Choosing a target

| Target | Integrated loudness | True peak ceiling |
|---|---:|---:|
| `STREAMING` | −14 LUFS | −1 dBTP |
| `LOUD` | −10 LUFS | −1 dBTP |
| `QUIET` | −20 LUFS | −2 dBTP |
| `KEEP` | input level | −1 dBTP |

These are starting points. A custom `Target` accepts −70 to 0 LUFS and
−24 to 0 dBTP. Set `keep` to use the measured input level. The bass and
treble goals are RMS offsets from the middle band, each within ±60 dB.
For example, `master.Target { low_db: -1.0, ..master.STREAMING }` asks
for a little more bass than the default −3 dB. Treble defaults to −9 dB.
Set `peaks_only` to leave out the EQ, width and compression, so that only
the gain and the limiter work.

At amount 0 every sample is copied bit for bit, even over the ceiling.
From 0 to 1 the loudness goal moves linearly in LU. The EQ, width and
compression also increase with amount. Any positive amount protects the
full peak ceiling.

## Reading the report

- Compare `before`, `shaped` and `after` for the input, the sound before
  final gain and limiting, and the actual output. Each gives integrated
  LUFS and dBTP. The meter floor is −120. If a quiet recording falls
  below the loudness gate, a second measurement with known gain gives
  `reference_lufs` for choosing the gain without changing the original reading.
- `balance` gives the RMS levels below 160 Hz, from 160 to 3200 Hz and
  above 3200 Hz. Each shelf moves halfway towards its goal, up to 3 dB.
  At full strength the side channel rolls off to zero in the bass, stays
  unchanged in the middle and rises by 8% at the top.
- `thresholds_db` puts the three linked compressors 2 dB above each
  corrected band level, bounded to −60 through 0 dBFS. The full ratio is
  1.35 to 1. A reverse pass with neutral ratios cancels crossover phase rotation.
- `drive_db` is the gain into the final stage. If needed, the look-ahead
  limiter catches sample peaks. The four-times oversampled meter checks
  the result including the last interpolation taps. A negative `trim_db`
  accommodates peaks between samples. Up to five trials recover loudness
  lost to limiting, each starting from the same shaped audio.
- Show `goal_lufs` alongside `after.lufs`. When `reached` is false the
  result missed by more than half a LU or had no gated reading.
  `shortfall_lu()` gives the LU below target, zero when at or above target,
  or `.None` when a gated comparison is unavailable. Silence
  stays silent. Recordings shorter than 400 ms have no loudness window.
  An isolated transient can reach its peak ceiling well below the goal.
