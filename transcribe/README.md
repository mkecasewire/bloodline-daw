# Turning a recording into notes

This is an offline analyser. Create a `Recording.new(rate)` with the sample
rate in Hz (8,000 to 192,000). Append consecutive blocks with `mono(samples)`
or `stereo(left, right)`. Check each boolean result. Unequal channel lengths
or a total above 100 million frames are refused without appending a partial
block. Non-finite samples become silence. Stereo is mixed to mono, with
polarity detection to avoid cancelling opposite channels.

Run analysis on a worker when all blocks have arrived. The recording retains
one float per frame. Choose the function that matches the source.

- `pitch_curve(recording)` returns a point every 10 ms in seconds, or an empty
  list if nothing was voiced. Zero Hz marks unvoiced frames. Confidence is
  the probability assigned to the selected period, not a calibrated estimate
  of note accuracy.
- `melody(recording, tempo)` tracks one voice. Notes carry start, length, MIDI
  pitch and velocity, and the mean deviation in cents. Use the curve if the
  exact shape of a slide matters. Five voiced frames are required for a note.
- `drums(recording, tempo)` returns time-ordered hits. Several can have the
  same time. Snare includes claps. Strength is linear relative to the peak
  of that frequency band, so compare hits within a class.

Pass `.None` for seconds or `.Some(bpm)` for unquantised quarter-note beats.
Tempo outside 1–1,000 BPM falls back to seconds. Project placement, mappings
to drum keys, and undo belong to the caller.

## How it works

The pitch tracker adapts Mauch and Dixon's [pYIN (ICASSP 2014)](https://doi.org/10.1109/ICASSP.2014.6853678).
It integrates a Beta(2,10) threshold distribution over successive minima
of the cumulative mean normalised difference. A Viterbi path links up to
five continuous pitch candidates and an unvoiced state per frame. Changes
of slope distinguish slides from sudden pitch steps. Short dips in level
identify repeated notes.

The drum detector looks for sharp increases in overlapping Hann-windowed
spectra about 3 ms apart. Attack and decay power distinguish a bass thump,
resonant body, snare noise and short or sustained metallic noise. Different
bands can trigger together. A 36 ms holdoff groups parts of one hit, so
very fast rolls can merge. Loud claps can mask a simultaneous hat, and a
bright hat can also trigger a snare. Neither mode separates a full mix.

Run `blood test transcribe/ --show-output` for the generated reference
signals and scores. Drum rows give the kind, reference count, detected
count and one-to-one matches within 50 ms. These tests use synthetic sounds,
not a measure of accuracy on arbitrary recordings.
