# Vocoder

Create a `vocoder.Device` for 8000–192000 Hz. The device takes the sound to
shape (the carrier) in the two writable channels and the controlling voice
in two read-only channels. For a mono voice pass the same view twice.

```blood
let .Some(d) = move vocoder.Device.new(48000.0) else { return }
for i in 0..11u64 { assert d.set(i.to_u32(), catalog.VOCODER_SOUNDS[3].values[i]) }
d.process(mut left, mut right, voice_l, voice_r)
```

The routing layer must provide the second stereo pair at the same sample
rate and in time with the carrier. In the app this is effect 21, and the voice is
the track that it follows. With no
carrier, supply writable silence and select the built-in source. In that
case use 100% wet for full level. To monitor the unprocessed carrier, set
mix to zero and output to 0 dB.

Calls to `process` use equal lengths of at most 4096 frames. Empty, oversized
or unequal slices leave audio and state untouched. Non-finite samples count
as silence. Filter input is bounded to ±32. There is no lookahead or block
delay, though the filters and envelope followers take time to respond.
`reset()` forgets the held voice, filter histories and oscillator phases,
retains settings and finishes glides. The device reserves all storage in
`new`. Get `params()` on the UI thread.

## Controls

`catalog` holds the controls and the six sounds in `VOCODER_SOUNDS`. Use
`set(index, value)` or apply one of those rows. Invalid settings return false without changing the sound.

| Index | Control | Use |
|---|---|---|
| 0 | Bands | 8–32. More bands separate closer pitches. |
| 1, 2 | Attack, release | Milliseconds for the envelope to cover 63% of a step. |
| 3 | Shift | −12 to +12 semitones. Positive moves the voice shape higher. |
| 4 | Sibilance | Amount of centred noise available to the high bands, in percent. |
| 5 | Built-in synth | 0 for external stereo, 1 for three band-limited saws. |
| 6 | Root | MIDI pitch 24–72, A4 = 69. |
| 7 | Chord | 0 major, 1 minor, 2 suspended fourth, 3 fifth and octave. |
| 8 | Hold | 1 freezes the current envelopes and sibilance detector, 0 follows again. |
| 9 | Mix | Percentage of wet sound. The dry path is always the original carrier. |
| 10 | Output | Trim after the mix, in dB. Allow headroom for peaks above full scale. |

## How it works

Matched analysis and synthesis banks span 80 Hz to the lower of 9000 Hz and
37.5% of the sample rate, with equal spacing in octaves. Each filter is two
cascaded band passes. Neighbours have opposite synthesis polarity to reduce
cancellation at their overlap. The louder voice channel in each band drives
both carrier channels, preserving the carrier's stereo position. Shift
interpolates the envelopes along this log-frequency grid. Values outside
the grid fade to zero.

A high fraction of voice energy above 40% of the bank's upper frequency
opens the noise feed. It starts at 20% of total envelope power and reaches
full strength at 70%. The extra noise travels through the upper carrier
filters and follows the voice, so consonants can come through a dark synth.
The built-in oscillator uses a polynomial step correction at each saw reset.

Continuous controls glide for 20 ms. A change of band count transfers the
current envelopes to the new grid and crossfades for 20 ms. A third bank
keeps the latest request ready if another arrives during the fade.

## Measurement and listening

Run `blood test vocoder/` and, after `blood pkg fetch`, `node vocoder/bench.mjs`.
The benchmark builds an isolated release Wasm module and times only the
processing call on 128-frame stereo blocks. The level test allows 4 dB of
RMS spread across all 25 band counts for a seeded noise carrier controlled
by either a 550 Hz sine or noise at 48 kHz. That is a repeatable comparison,
not a loudness guarantee for speech.

Check real sung and spoken lines by ear. Listen for word clarity, excess
hiss on breaths, and whether s, f and t still cut through a dark carrier.
Compare the six starting sounds at matched levels. Sweep the shift control
and change band count on sustained vowels, then hold and release a vowel
over a stereo instrument. Check for image movement and clicks, especially
at low sample rates.
