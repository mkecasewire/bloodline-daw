# Rearranging a loop

Pass the slice starts in source order to `make`. Copy `frame` from the cuts,
put the corresponding beat positions (in frames) in `grid`, and mark the first
cut of each bar with `downbeat`. Mark any extra accents with `strong`. A loop
starts at zero and ends at `frames`. Both sequences must increase strictly.
There can be up to 128 slices so each can have its own sampler key. For an
unquantized loop use the original starts for both sequences.

The generator uses our own SplitMix64 stream per bar. Amount sets the percentage
chance of selecting each eligible step. At zero, keep the original timing exactly.
Otherwise use the grid with, optionally, the chosen source slice's early or late
offset, limited to a third of the adjacent interval. Bar starts stay on the grid.
Protection keeps the first hit, bar starts and marked accents intact.

- Shuffle permutes selected slices within a bar.
- Roll strikes a slice twice or four times. Stutter retriggers the previous
  slice four to eight times. Very short slots limit the repeat count.
- Half time puts one hit on alternate slots, reading the first half of the bar.
  Drop leaves selected slots silent.
- Fill picks from the last bar, with pitch changes, reversals and faster rolls
  near the end. Use `another` with the same timing settings and a new seed to
  regenerate one zero-based bar while retaining other edits.

Edit the returned steps freely. Each length includes all repeats. Gain is linear
from 0 to 8, pitch is −36 to +36 semitones. `notes` expands 1–64 repeats into
integer frame positions, omits rests and assigns key = first key + slice index.
The sampler needs separate per-trigger direction, gain and pitch controls.

Call `render` once per channel off the audio thread with a destination of the
desired size. It clips or pads with silence, without stretching the pattern.
Playback uses linear interpolation and changes speed with pitch. It stops at
the slice end. No anti-alias filter is applied on upward transposition.
An unchanged full loop copies exactly. Edited triggers have linear fades of
up to 64 frames per end, with zero jump at the seam. For full-scale constant
signals at unity and triggers at least 128 frames long the ramp step is at
most 1/64. Shorter triggers have steeper fades and one or two frames are silent.
