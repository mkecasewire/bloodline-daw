# Finding the key and chords of a recording

`harmony` is a streaming offline analyser with zero host imports. Run it in a worker on decoded
planar `f32` audio at 8,000 to 192,000 Hz, mono or stereo.

## Usage

1. Call `harmony.Analyzer.new(sample_rate)` (`8000.0..=192000.0` Hz; returns `.None` otherwise).
2. Feed consecutive chunks in any size via `feed_mono(samples)` or `feed_stereo(left, right)`.
   Check each `bool` return: mismatched stereo lengths, non-finite samples (`NaN` or `±Inf`), or
   audio exceeding 2 hours return `false` without mutating state. Empty slices are valid no-ops.
   Stereo mixes down to mono (`0.5 * (L + R)`). Output is invariant to chunk size.
3. Call `finish()` for change-segmented chords, or `finish_on_beats(beats)` with strictly
   increasing, non-negative finite beat times in seconds (returns `.None` on an invalid grid).
   Both borrow `Analyzer`, so callers can re-run with a new beat grid without re-feeding audio.
   Call `reset()` to clear accumulated audio while reusing scratch buffers.

### Output types

- `Analysis { duration, tuning_cents, key, chords }`:
  - `tuning_cents: Option<f64>` — estimated tuning deviation in `[-50, 50)` cents relative to
    A4 = 440 Hz, estimated first and applied before chroma extraction; `.None` when no steady
    tonal tuning peak is present.
  - `key: Option<KeyEstimate>` — `primary` and `runner_up` (`Key { tonic: 0..11, mode: .Major |
    .Minor, confidence: 0..=1 }`), or `.None` for silence, noise, drums, speech, or fewer than
    three active pitch classes (such as a single note).
  - `chords: Vec<ChordSpan>` — contiguous spans covering `0.0..duration` in seconds. Each span
    holds `Option<Chord>` (`Major`, `Minor`, `Dominant7`, `Minor7`, `Sus2`, `Sus4`, `Power`),
    where `.None` means "no chord".
- Display helpers: `pitch_name(pc)`, `Key.text()`, and `Chord.text()`.

### What connecting to `app` needs

- Run `Analyzer` on a background Web Worker (or off-main-thread wasm instance) fed with planar
  `f32` chunks from decoded clips, because 5 minutes of stereo takes ~1.1 s in wasm.
- Keep `harmony/` out of `session/` if `.Fs` capability restrictions apply (`audio` 0.0.24
  declares `.Fs` even though `harmony` performs no file I/O).
- Map `KeyEstimate.primary` and `runner_up` to project/clip metadata, and optionally pass project
  beat timestamps (`offset + i * 60 / bpm`) into `finish_on_beats` when the clip tempo is known.
- Display `.None` cleanly as "No key" / "No chord" rather than hiding failed estimates.

## Published methods

- **Anti-aliased decimation:** cascaded 23-tap Blackman-windowed half-band FIR filters bring
  8–192 kHz input into `[8, 16)` kHz (~−77 dB stopband) with exact linear phase.
- **Harmonic/percussive masking:** 5-frame temporal median and 9-point strided spectral median
  Wiener masking over Hann STFT magnitudes (`audio.hann_window`, `audio.fft_radix2_inplace`),
  following D. Fitzgerald, *"Harmonic/Percussive Separation using Median Filtering"*, DAFx-10 (2010).
- **Peak refinement & circular tuning:** log-magnitude parabolic peak interpolation (J. O. Smith &
  X. Serra, *"PARSHL"*, ICMC 1987) feeding a 1-cent circular deviation histogram with Gaussian
  smoothing and resultant-length gating (K. Dressler & S. Streich, *"Tuning Frequency Estimation
  Using Circular Statistics"*, ISMIR 2007).
- **Chroma extraction:** tuning-shifted 3-bins-per-semitone log-frequency spectrum compressed with
  `ln(1 + 15 x)` and factored via support-gated dual-atom coordinate-descent NNLS (normal + weak-
  fundamental harmonic templates), adapting M. Mauch & S. Dixon, *"Approximate Note Transcription
  for the Improved Identification of Difficult Chords"* (NNLS Chroma), ISMIR 2010.
- **Chord segmentation:** cosine similarity with missing-tone penalty and mild bass tie-breaking
  over 85 states (12 roots × 7 kinds + NoChord) decoded by exact O(T·S) Viterbi HMM smoothing,
  following T. Fujishima (ICMC 1999), A. Sheh & D. Ellis (ISMIR 2003), and L. Oudre, Y. Grenier &
  C. Févotte (ISMIR 2009).
- **Key estimation:** Pearson correlation against the Krumhansl & Kessler (1982) / Krumhansl (1990)
  major and minor probe-tone profiles, combined with Temperley-style (2007) diatonic scale fit,
  detected-chord cadential fit, and phrase-boundary anchors.

## Measurements

Run `blood test harmony/ --show-output` to run the synthetic evaluation across all 24 keys, four
timbres (`Rich`, `Piano`, `Mellow`, and `WeakFund` with fundamental ~18 dB below harmonic 2),
detunings up to ±40 cents, drum grooves on top, non-root bass inversions, monophonic melodies,
single notes, and non-tonal signals (silence, DC, white/pink noise, drums, and speech-like formants).
These numbers measure synthetic test audio, not arbitrary commercial recordings.

- **Key accuracy (72 recordings, all 24 keys):** 64/72 exact (88.9%), 67/72 top-2 including
  runner-up (93.1%). By slice: clean progressions 22/24 exact (24/24 top-2); drums + inversions +
  Aeolian `i-VII-VI-VII` loops 18/24 exact (19/24 top-2); monophonic melodies 24/24 exact.
  Confusions: 5 relative major/minor (3 caught as runner-up), 0 parallel, 0 fifth, 3 `bVII` major
  on `i-VII-VI-VII` loops where `VII` occupies half the recording, 0 no-answer.
- **Chord accuracy (256 spans, all 7 kinds + NoChord):** 252/256 exact (98.4%), 0 wrong roots,
  32/32 exact `NoChord`. Confusions: 3 `Minor` predicted as `Minor7` (under inversions with strong
  upper harmonics) and 1 `Minor7` predicted as `Minor` (under piano decay with drums).
- **WebAssembly benchmark (5 minutes of stereo audio, zero-import wasm32 in Node v22.23.5):**
  - 44.1 kHz stereo (13,230,000 frames): **1.09 s** warm / **1.12 s** cold (~275× real-time;
    `feed_stereo` 1,072 ms, `finish` 19 ms; 7.6 MB linear wasm memory; 83 KB wasm binary).
  - 48.0 kHz stereo (14,400,000 frames): **1.14 s** warm / **1.10 s** cold (~263× real-time;
    `feed_stereo` 1,123 ms, `finish` 19 ms; 7.6 MB linear wasm memory).
