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

- **Noise.** Supply a noise-only interval, or pass `.None` to search for one.
  The search accepts only an unbroken quarter second, with no digital silence
  in it, whose level is steady to within 3 dB (measured with treble weighted up)
  and which is not tonal. It learns from the quietest of those. If there is
  none, the take comes back unchanged: ask for a selection. That happens with
  clean gated loops, takes whose pauses are too short, and hum
  clearly louder than the hiss (run `dehum` first). A steady noise that belongs to the music,
  such as a long shaker or cymbal wash, can still be mistaken for hiss.
  Windows holding digital silence inside a selection are left out.
  The analysis pass measures mean spectral power. The filter uses
  Ephraim and Malah's 1984
  [decision-directed SNR estimate](https://webee.technion.ac.il/Sites/People/IsraelCohen/Publications/icassp04.pdf)
  with Wiener gain, a 0.16 gain floor and mild smoothing across bins. Where a
  group of bins jumps above its own recent level, the current frame counts for
  more, so onsets pass. Both channels share a gain computed from their combined power.
  Lookahead is one FFT window, the smallest power of two covering 20 ms, at
  least 256 frames. A profile containing music can dull it. Noise louder than the learned stretch
  is reduced less: steady hiss falls by about 15 dB, but by about 12 dB when it
  is 3 dB louder and 6 dB when it is 6 dB louder. Noise bursts may remain
  audible. Quiet broadband bursts, such as consonants and hats, lose up to about
  3 dB when they start 10 dB above the hiss and about 0.5 dB at 20 dB.
  An empty or silent selection bypasses filtering.
- **Hum.** A first pass over the take chooses 50 or 60 Hz. The fundamental must
  stand out in a quarter of the windows that are not silent, or nothing is cut.
  Local sinusoid fits then make narrow cuts there and at up to five overtones.
  Both channels share the frequency and the decision to cut.
  Each cut needs a peak above the two neighbouring guard frequencies, and stops
  where the audio holds less energy than the hum. Up to about a second next to a
  point where hum starts or stops may keep part of it.
  Quiet audio up to about 60 ms before hum starts or after it stops can gain a little hum.
  Digital silence longer than a millisecond stays silent.
  Fits overlap by at least half a window, with at most one second of lookahead.
  Takes under half a second pass through. A missing fundamental, rapid drift,
  drift beyond 0.5 Hz, hum in only a small part of the take, or strong bass or
  frequent kicks can hide hum. If bass hides it in more than three quarters of
  the take, nothing is cut, not even in the pauses where the hum is heard: pass
  each pause of half a second or more as its own sample. Notes within 0.5 Hz of a mains frequency, and
  regular kicks with energy there, can be mistaken for it.
- **Clicks.** Two kinds of click trigger a cubic bridge on both channels: a pair
  of opposed steps above the surrounding slopes, and a sudden bend after which
  the audio returns within half a millisecond to what linear prediction from the
  16 ms before it expects. The second finds clicks that decay, ring or swell.
  Lookahead is at most 1.5 ms. Long scratches, clicks buried in treble or noise,
  decays slower than about 0.1 ms or clicks at the very ends may be missed.
  Very short intentional impulses can also trigger a repair.
- **A drawn place.** `take.paint_out(patch)` changes the take in place, and `take.find_tone(frame, hz)` gives the patch of a tone.
  Measured on synthetic chords: a tone with two overtones is left at -91 dBFS or less while the music around it changes by -44 dB, and a
  noise 4.6 dB louder than the chords ends 14 dB below them. A note that begins or ends inside the patch is not brought back.
- **Silence.** A frame counts as sound if either absolute sample exceeds the
  linear threshold. At least `gap` quiet frames split a take. Padding is applied
  to both ends and touching ranges merge. The scan uses no lookahead and
  finalises ranges after seeing the gap and allowing for padding. Isolated
  peaks count as sound.

Run `blood test repair/ --show-output` for synthetic measurements. The noise
and hum tests report reduction in RMS error against a clean reference. Tone,
hit and bass changes use the gain of the output projected onto that reference.
