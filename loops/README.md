# Finding loops

A sampler holds a note by repeating a part of its recording. This package finds parts whose repeat is not heard. It also
says where the sound begins and which pitch it has. It works on a whole recording at once, so call it in a worker.

`loops.find(rate, left, right)` takes 8,000 to 192,000 Hz, with an empty `right` for mono, and returns `Found`:

- `start`: the first frame of the sound, after silence, noise or a single crackle.
- `pitch`: `hz`, the nearest `key` as a MIDI note, and how many `cents` the sound is above it. A sampler with that root
  key is in tune when it is tuned by `-cents`. `.None` for noise, chords, drums without a clear tone, and melodies.
- `loops`: up to five, the best one first. Empty if the sound cannot be held, as that of most drums.

It returns `.None` for silence, channels of different lengths, and samples that are not finite or far too large. To search
only a part of a recording, pass slices and add their first frame to the places that come back.

A `Loop` goes from `start` up to, but not including, `end`. `score` is from 0 to 1. From about 0.8 it is hard to hear, and
below 0.5 it is the best that this sound allows. `blend` is the number of frames that have to fade, or 0 if both ends fit as
they are. The fade is a straight line and lies before `end`:

```
part = (i - (end - blend)) / blend                       for i from end - blend up to end
out[i] = x[i] * (1 - part) + x[i - (end - start)] * part
```

That is how the Crossfade of the Sampler works, so `blend / rate` is its value in seconds. Where the two sounds are not alike, it also
divides `out[i]` by the root of `part² + (1 - part)²`, which keeps the power.

## How it works

1. The level in steps of 5 ms shows where the sound begins and where it has faded by 40 dB. Loops lie between, in the
   first 30 seconds (`SEARCH_S`).
2. Sixteen beginnings are compared with every possible end, in a copy with about 8,000 frames a second. The 80 ms around
   both ends are correlated by FFT, so the shape of the waves, slow swings and vibrato all have to fit.
3. Level and the balance of 24 bands of a third of an octave must be alike at both ends. More than 3 dB of level or 9 dB of
   colour rules a loop out.
4. The best pairs are placed to the frame with both channels at the full rate. Both ends then move together, by up to 5 ms,
   to where the step between them is smallest. If they still differ, the blend is 10 to 150 ms: the less alike, the longer.
5. The score multiplies how alike the waves, level and colour are with how long the loop is. A loop has at least 0.1 s. Waves
   that do not fit, such as those of noise, need seconds, or the ear hears them come back.

The pitch comes from `transcribe`, is checked for a wrong octave above 2,000 Hz, and is then measured again over 20 ms at 24
places in the first 3 seconds.

## Limits

- A single cycle of a wave, or any sound under about 0.3 s, gets no loop.
- A blend in a straight line dips by up to 3 dB where the waves differ, as in steady noise. The Sampler evens that out.
- Only the ends are compared. A recording of several notes can get a loop that holds more than one of them.
- Tried on computed sounds only, not on recordings of real instruments.
