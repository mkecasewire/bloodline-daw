# Sample rate and integer output

Use one converter per recording or stem, and one dither state per output file. The order
is **rate → level → dither**. Keep floating-point samples for playback or further editing.
Only quantise once, immediately before the encoder.

## Streaming

1. Make `convert.Settings { input_rate: 44100, output_rate: 48000, frames: n, channels: 2 }`.
   Rates are whole Hz from 8000 through 192000. Supply 1 to 2^48 source frames. Set
   `quality: .Preview` for a quicker preview, or leave it at `.Export`.
   `settings.out_frames()` checks these values without building a filter. It returns
   `.Some(max(1, round(n × output_rate / input_rate)))` or `.None` for invalid settings.
2. Unwrap `convert.Resampler.new(settings)` once. Until `s.is_finished()`, if
   `s.next_frame()` gives an index, call `s.feed(left, right)` with samples starting there.
   It consumes a prefix, possibly zero when full. Then call
   `s.read(mut out_l, mut out_r)` and use only the returned count. A short read is normal.
   Keep reading when there is no more input. No separate flush or delay trim is needed.
3. For a loop, set `wrap: true` and honour the requested indices. The filter needs the
   tail before frame zero and the beginning again at the end. Very short loops may wrap
   several times. The clock spans exactly one source cycle in the rounded output length.
   Ordinary files read forward from zero and have silence beyond both ends.
4. Adjust level on the **converted** signal. For peak normalisation, measure that signal
   first, then replay it with a fixed gain. Filtering can create new peaks.
5. Unwrap `convert.Dither.new(output_rate, 16, .Shaped, seed)`. Pass each level-adjusted
   block to `d.process(left, right, mut words_l, mut words_r)`. Each output slice must
   match its input length. Sum the returned counts of over-scale frames, counting a
   stereo frame only once. For FLAC, interleave the two signed `i32` slices in
   left-right order and use the encoder's integer `write` method.

Both stages take separate channels. For mono use empty right slices. For stereo supply
equal lengths. Bad lengths leave the state untouched and return zero from feed/read or
`.None` from process. Use nonempty buffers so the stream can progress. See
[the chunk tests](convert_tests.blood) for a complete loop.

## Filter measurements

The existing `audio.MonoResampler` missed the −120 dB target on every pair. We use
`audio.resampled_frames` for length and a separate Kaiser-windowed sinc for the samples.
Each row of filter weights sums to one. The clock advances by an exact integer
fraction. Long phase periods use linear interpolation between adjacent filter rows. Memory depends on the
rates and quality, never the song length. Equal rates bypass the filter bit for bit.
During filtering non-finite input becomes silence.

Export uses a radius of 112 lower-rate frames and a Kaiser beta of 16. Preview uses
32 and 8. For the pairs below, the passband ends at 20 kHz or 90% of the lower Nyquist
frequency for export, 80% for preview, whichever is lower. Both modes target less
than 0.01 dB ripple. The residual limits are −120 dB for export and −80 dB for preview.

Run `blood test convert/ --show-output` to repeat the measurements. All columns after
the rate pair are in dB. Level is the change at 1 kHz. Ripple is peak to peak.
Residual is the worst RMS error relative to a full-scale sine across the steady tones
and stopband sweeps. It includes aliases, images and numerical noise. The final column
measures the in-band sweep separately.

| Filter | kHz | Level | Ripple | Residual | Passband sweep |
| --- | --- | ---: | ---: | ---: | ---: |
| MonoResampler | 44.1 → 48 | −1.10e−5 | 0.001713 | −6.57 | −76.86 |
| MonoResampler | 48 → 44.1 | 6.39e−7 | 1.396009 | −75.06 | −32.38 |
| MonoResampler | 96 → 48 | −8.27e−8 | 0.001739 | −75.44 | −84.76 |
| MonoResampler | 48 → 96 | −1.43e−5 | 0.000821 | −6.52 | −84.94 |
| MonoResampler | 192 → 44.1 | −5.04e−8 | 1.432487 | −75.40 | −32.15 |
| Export | 44.1 → 48 | 3.15e−8 | 1.34e−7 | −149.79 | −150.29 |
| Export | 48 → 44.1 | −6.66e−8 | 2.39e−7 | −150.82 | −150.11 |
| Export | 96 → 48 | −8.27e−8 | 1.80e−7 | −153.13 | −153.13 |
| Export | 48 → 96 | −4.83e−8 | 2.62e−7 | −151.22 | −151.68 |
| Export | 192 → 44.1 | −4.87e−8 | 2.12e−7 | −152.38 | −151.79 |
| Preview | 44.1 → 48 | −8.33e−5 | 0.001043 | −82.47 | −87.39 |
| Preview | 48 → 44.1 | −1.32e−4 | 0.001004 | −82.54 | −88.35 |
| Preview | 96 → 48 | −7.23e−5 | 0.000894 | −82.88 | −88.66 |
| Preview | 48 → 96 | −7.23e−5 | 0.000894 | −82.88 | −87.29 |
| Preview | 192 → 44.1 | −1.32e−4 | 0.000999 | −82.58 | −88.51 |

[The probes](quality_tests.blood) include 100 Hz, 1 kHz steps, the passband edge and
a 200 ms sweep. For upsampling we also probe 50 Hz below input Nyquist, where the
original converter produces its largest image. For downsampling we probe and sweep
above output Nyquist. We discard 10 ms at both ends and fit only the amplitude of
the expected sine in each 10 ms window. The expected stopband output is zero.

## Dither

`.Round` matches the WAV writer's rounding, including negative half steps. Full scale
is ±32767 or ±8388607. `.Triangular` subtracts two uniform draws per channel per frame.
`.Shaped` uses first-order error feedback at 16 bits and 44.1 or 48 kHz, and triangular
dither elsewhere. See Udo Zölzer, [Digital Audio Signal Processing, second edition](https://doi.org/10.1002/9780470680018),
figure 2.31. The power multiplier is `4 sin²(π f / rate)`. The feedback uses the error
before clipping, bounded by 1.5 integer steps. Zero and non-finite inputs give zero
and reset feedback for that channel. Random streams still advance through silence.

For a −100 dBFS sine in 16 bits at 48 kHz (65,536 frames, bin 1361, seed 0), rounding
alone gave silence with mean error effectively zero and standard deviation 0.23170
steps. Triangular dither gave −99.96 dBFS with mean error −0.000015 steps, standard
deviation 0.49955 and channel correlation 0.00376. The largest harmonic through the
24th was −133.65 dBFS. For a half-scale constant at 44.1 kHz, seed 42, measured
shaped noise power divided by prediction in eight equal bands from low to high was
0.963, 1.004, 0.992, 0.995, 0.986, 0.981, 0.992, 0.981.

## WebAssembly timing

Five minutes of stereo from 44.1 to 48 kHz took 9.15 s for export and 4.01 s for
preview, including shaped 16-bit output. A repeat during concurrent builds and tests
after a loop-only change took 19.06 s and 6.78 s respectively. Both runs produced the
same PCM checksums for each setting. These are offline timings on a shared
machine.

We timed a temporary Blood wrapper compiled with Blood 0.0.24 and Clang/LLD 19.1.7
for wasm32-unknown-unknown in Node 24.22.3 on an AMD EPYC 9V74. Each call used two
repeating 4096-frame buffers of half-scale sines (93 and 133 cycles), unity gain,
seed 42, and buffers of up to 4096 frames. Each mode had a five-second audio warm-up
and three timed calls, alternating order. Medians include setup and a checksum over
14,400,000 output frames. They exclude file I/O and copying across the JS boundary.
