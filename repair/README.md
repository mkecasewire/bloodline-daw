# Recording clean-up

Pass planar audio as `repair.Sample { rate, left, right }`. The rate is a whole
number of Hz between 8000 and 192000. Both channels are `Vec<f32>` and must be
the same length. Omit the right channel for mono.

```blood
let original = repair.Sample { rate: 48000, left, right }
let quiet = repair.Span { start: 0, end: 12000 }
let less_hiss = original.denoise(.Some(quiet), amount: 0.8)
let less_hum = less_hiss.dehum(.{})
let take = less_hum.declick(.{})
let parts = take.sound(threshold: 0.01, gap: 9600, padding: 2400)
```

Each edit borrows the input and returns a new sample with the same timing.
Keep the original for undo. For successive edits the caller can discard the
intermediate results. The amount is a linear wet mix from 0 to 1, default 1.
Nonpositive or nonfinite amounts and invalid input layouts return an exact copy.
Active repairs treat nonfinite samples as silence. Invalid layouts or thresholds
give no sound ranges.

Times are frame indices. All ranges include the start and exclude the end.
The optional `chunk` setting defaults to 4096 frames and is at least one.
Pass the whole take once. The tools step through it in chunks, reading context
on either side directly from the input. Analysis windows stay on a fixed grid
regardless of chunk boundaries. Scratch space is independent of take length.
These are offline operations, with no net delay in the result.

- **Noise.** Supply a noise-only interval or pass `.None` to learn from the
  quietest non-silent block of roughly a quarter second. The analysis pass
  measures mean spectral power. The filter uses Ephraim and Malah's 1984
  [decision-directed SNR estimate](https://webee.technion.ac.il/Sites/People/IsraelCohen/Publications/icassp04.pdf)
  with Wiener gain, a 0.16 gain floor and mild smoothing across bins. Both
  channels share a gain computed from their combined power. Lookahead is one
  FFT window, the smallest power of two covering 20 ms, at least 256 frames.
  A profile containing music can dull it. Changing noise and bursts may
  remain audible. An empty or silent selection bypasses filtering.
- **Hum.** Local sinusoid fits make narrow cuts at 50 or 60 Hz and up to five
  overtones. Both channels share the frequency and the decision to cut.
  Each cut needs a peak above the two neighbouring guard frequencies.
  Fits overlap by at least half a window, with at most one second of lookahead.
  Takes under half a second pass through. A missing fundamental, rapid drift,
  drift beyond 0.9 Hz or a nearby strong note can hide hum. Sustained musical
  notes at mains frequencies can be mistaken for it.
- **Clicks.** A pair of opposed steps above the surrounding slopes on either
  channel triggers a cubic bridge on both. Lookahead is at most 1.5 ms.
  Long scratches, clicks buried in treble or at the very ends may be missed.
  Very short intentional impulses can also trigger a repair.
- **Silence.** A frame counts as sound if either absolute sample exceeds the
  linear threshold. At least `gap` quiet frames split a take. Padding is applied
  to both ends and touching ranges merge. The scan uses no lookahead and
  finalises ranges after seeing the gap and allowing for padding. Isolated
  peaks count as sound.

Run `blood test repair/ --show-output` for synthetic measurements. The noise
and hum tests report reduction in RMS error against a clean reference. Tone,
hit and bass changes use the gain of the output projected onto that reference.
