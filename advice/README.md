# Mix checks

Run this package in a worker on a render of the song. It reads the samples without
changing them. It makes suggestions for a listener to check.

1. Start one `Scan.new(rate, source, edges)` per stream. Use `.Track { id }` with the
   session ID and post-fader stereo output of a track expected to sound. Skip intentionally
   muted and empty tracks. Use `.Mix { target: -16.0 }` for the final mix, substituting
   the chosen target in LUFS. The rate is 8,000–192,000 Hz and the target is −70 to 0.
   Supply sorted, unique clip boundaries in frames from the render origin, including
   any end at the very end of the render. The index is the first sample after the cut.
   Use `[]` when boundaries are unknown. Bad settings give `.None`.
2. Call `scan.feed(left, right)` with consecutive blocks, including silence from frame
   zero. A channel length mismatch or a non-finite sample returns false without
   consuming the block. Feed both sides of a mono source the same samples.
3. Collect `let report = (move scan).finish()`. Keep the reports, not the raw audio.
   Each track report stores one small band summary per half second. For each pair of
   tracks sharing the same origin and sample rate, call `masking(a, b)` once.
4. Display `report.findings` and the pair findings. Show `value` with
   `kind.unit()` and `kind.action()`. Use `source`, `at` in seconds and optional
   `hz` to select the track, seek and highlight the frequency. `.Masking` includes
   the other track's ID. Broadband checks have no frequency. DC has frequency zero.

## Calibration

These examples use generated stereo signals at 16 kHz for two seconds, as in
`advice_tests.blood`. Run `blood test advice/`. Values are rounded for the table.
A higher or lower result may be intentional in a real recording.

| Check | Control without this finding | Example with the finding | Decision |
|---|---|---|---|
| Clipping | Single peak at 1.0 | −1.25 at frame 1,234 | Magnitude above 1 or three identical samples at magnitude ≥0.9999 |
| True peak | −2.93 dBTP | −0.005 dBTP | Above −1 dBTP |
| Shared band | 10.46 dB apart | 1.41 dB apart near 1 kHz | At most 4 dB apart |
| Bass in mono | 0 dB change | −25.59 dB at 90 Hz | More than 12 dB lost |
| DC offset | +0.003 | −0.020 | Absolute mean ≥0.01 on either side |
| Mains tone | 49 Hz, −0.18 dB contrast at 50 Hz | 50 Hz, −40 dBFS and 80 dB contrast | ≥−54 dBFS and ≥18 dB above both neighbours |
| Noise in a gap | −84.73 dBFS RMS | −52.69 dBFS RMS | −72 to −45 dBFS and at least 20 dB below the loudest window |
| Unheard track | −80 dBFS peak | Silence, floored at −120 dBFS | Below −90 dBFS for the entire track |
| Edge click | Smooth 2 kHz tone, 0.283 step and equal neighbouring slope | Jump of 0.147 from silence | At a marked edge, above 0.1 and over five times both adjacent steps |
| Loudness | −20.04 LUFS against −20 | Same mix against −12 | More than 4 LU from target |

True peak uses the meter's 4× interpolation. The test burst repeats two positive
and two negative samples with amplitudes 0.5 and 0.7. A sample over 1 also triggers
true peak. Seek to the largest raw peak or the first clipped plateau, the 10 ms
interval holding the largest true peak, and the largest qualifying edge jump.
Loudness uses gated integrated LUFS. Silence or too little audio for an integrated
reading produces no loudness finding.

The remaining local checks require three successive complete half-second windows.
They mark the beginning of the first qualifying run. Sharpening the limits this way
avoids flagging brief coincidences, at the expense of missing short defects.

- A shared band must dominate the next band by at least 6 dB on both tracks, at
  −34 dBFS or above, with stereo RMS at least −36 dBFS. The difference in
  (right power minus left power) divided by total power must be ≤0.6 between
  tracks. The value is the largest level gap in the run. This measures overlap,
  not whether the instruments ought to be separated.
- Bass compares stereo power with the power of the mono average after removing DC
  and two stages of 150 Hz low-pass filtering. Bass must reach −36 dBFS RMS and
  be within 10 dB of the full signal. The reported frequency is the strongest
  low meter band.
- DC means must agree to within 0.005 between consecutive windows. The mains
  check uses Goertzel measurements at 50 and 60 Hz and their neighbours 2 Hz away.
  A sustained musical tone exactly on a mains frequency can also qualify.
- Hum and noise levels must stay within 3 dB between consecutive windows. A gap
  must have absolute autocorrelation below 0.3 at lags one and two. This rejects
  quiet sustained tones and can miss coloured noise.
