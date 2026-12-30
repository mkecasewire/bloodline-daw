# Multiband compressor

Call `multiband.Device.new(rate)` with 8000–192000 Hz. Use `params()` for the menu
and apply controls with `d.set(index, value)`. Projects save it as effect 18.
For playback, `Device.for_plan(rate)` retains the requested borders and fits
them from low to high so loading a plan gives the same result in any order.
Its histories and both filter banks are in the device. Setting controls, resetting,
reading meters and processing audio do not allocate.

Pass equal left and right channel slices of at most 4096 frames to
`d.process(mut left, mut right)`. It works in place. NaN and infinity count as
silence. Finite input is bounded to ±100,000 for headroom. Empty, oversized or
mismatched blocks change nothing. `d.reset()` clears histories and finishes
moves. Controls set before the first non-empty block take effect immediately.

## Controls

- **0** selects 2, 3 or 4 bands. **1–3** set their borders from low to high in Hz.
  **4** is the wet percentage. The defaults are three bands, borders at 160,
  1400 and 5000 Hz, and 100% wet.
- **5 + 10 × band** is the first control for each band, counting from zero.
  The offsets 0–9 are threshold (dBFS), ratio, attack (ms), release (ms),
  knee width (dB), gain (dB), on, solo, upwards and maximum lift (dB).
  Off bypasses compression and gain in that band. Solo listens to the selected
  bands together on the wet path. Use 100% wet to hear just those bands.
- `d.set` refuses invalid numbers, indices, fractions on choices and settings
  outside their listed ranges. With `Device.new`, a border request within 40–16000 Hz stops at
  45% of the sample rate and at a frequency ratio of 1.25 to its active
  neighbours. The neighbours stay put. Changing the band count fits borders
  from low to high, reserving space for higher ones. Inactive controls keep
  their settings. Read the resulting target with `d.value(index)`.
- `d.reduction(band)` reports the linked detector's change in dB. A cut is
  positive, a lift negative. Makeup, solo and the wet percentage are separate.

## Sound

The fourth-order Linkwitz–Riley split cascades two Butterworth low passes.
Subtracting that output from the matching second-order all-pass gives the
high pass. Each subsequent split applies its all-pass to all earlier bands.
This keeps their sum flat. `d.latency()` is zero, but the phase turns with
frequency. Even 0% wet follows that phase so parallel mixes cannot cancel
against an unfiltered copy. Ratio 1 and gain 0 give a neutral band.

Borders glide together geometrically in the prewarped frequency coordinate
for 20 ms or 40 ms per octave, whichever is longer. The integrators retain
their state. Other edits blend from the current gain over 20 ms. Band-count
changes crossfade banks over 20 ms, keeping only the newest pending count.

The louder channel controls both. Above threshold, downward compression
removes `(input dB − threshold) × (1 − 1/ratio)` with a quadratic knee centred
on the threshold. Upwards mode mirrors the curve below threshold and caps
the lift. It tracks a decaying peak to avoid lifting individual zero crossings.
Below −100 dBFS the detector requests no change. Reduction first falls back
with the release time, then follows the result with the attack time, each
time measuring 63.2% of the way (Giannoulis, Massberg & Reiss, JAES 2012).

## Starting points

Use `preset(index)` for indices 0–7. Each returns a name and 45 values to set
in order on a fresh device. Alternatively, `suggest(levels)` takes one measured
peak level per band, from −144 to +6 dBFS, low to high. Set the same borders
used to measure them. It suggests a 1.5:1 ratio, hard knee and threshold 6 dB
below each level, floored at −72 dBFS. The result takes off at most 2 dB at
the measured level with no makeup. Adjust by ear.

Run `node multiband/bench.mjs` after `blood pkg fetch` to measure a release
WebAssembly build with four active detectors and 128-frame stereo blocks.
The benchmark adds exports only in its temporary copy.
