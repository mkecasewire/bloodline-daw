# Granular instrument

This package has no device kind yet. It takes one recording, already decoded at
the output rate. Prepare the instrument with `Instrument.new(rate)` at 8–192 kHz.
Read `params()` and `preset(index)` outside the audio thread. Each of the eight
presets has 23 values in parameter order.

1. Apply settings with `set(index, value)`. A bad setting returns false and leaves
   the instrument alone. Positions, loop points, edge widths and spreads are
   fractions, except pitch spread in cents. Length is in milliseconds.
2. Start a key with `note_on(pitch, velocity)`, using MIDI pitch 0–127 and
   velocity 0–1. Release one with `note_off(pitch)` or all with `release_all()`.
3. While `active()`, call `render(mut left, mut right, sample_l, sample_r)` for
   up to 4096 frames. It adds to the stereo mix. Lend the same source each time.
   Pass an empty right source for mono. Missing or shorter-than-three-frame
   regions end playback silently.
4. Use `silence()` before changing the recording or starting a fresh export.
   This immediately clears voices and restores the chosen random seed.
   Setting parameters, note events, silencing and rendering allocate no memory.

Speed moves the grain launch point in source frames per output frame. Set zero
to freeze it, a negative value to scan back, or one to follow the recording.
When looping, position is relative to the selected region. The loop end is
exclusive. Reverse flips the playback of each grain independently of scan speed.
Pitch and random spread settings apply to new grains. Existing grains finish at
their original speed. A cubic fade with zero slope at both ends shapes each edge.

Each key has one voice. With eight voices busy, the oldest released voice gives
way first, then the oldest held one. The last sample of a stolen voice fades into
the incoming voice over 2 ms. Each voice may use up to the smaller of Density
and its equal share of 64 grains. A smaller share keeps evenly spaced grains,
preferring the newest in each group. Gain compensation estimates the loss from
cancellation over 30 ms. It cannot bring back a tone that cancels completely.

Interpolation uses 32-tap Blackman-windowed sinc filters with 128 fractional
steps. Cutoffs follow upward transposition in quarter octaves. The last filter
is reused above three octaves, so high notes can alias. The volume envelope has
linear attack, decay and release. A low-pass cutoff of zero bypasses filtering.

Run `blood test granular/ --show-output` for pitch, octave-up alias and level
measurements. Run `node granular/bench.mjs` after `blood pkg fetch` for a release
Wasm benchmark with eight held keys and 64 grains. Its exports live only in a
temporary benchmark build.

Before integrating, listen to attacks and loop boundaries on clipped recordings,
check whether sparse clouds pulse as intended, and compare perceived loudness,
stereo placement and treble on several different source recordings.
