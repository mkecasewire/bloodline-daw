# Separating a recording

Run this offline in a worker. The package needs planar f32 samples at the source rate and the
total number of frames. It has no host imports, project state or model weights.

## Reading and writing pieces

1. Call `separate.Job.new(method, rate, stereo, frames, amount)`. The sample rate is 8000–192000 Hz.
   Use `separate.default_amount(method)` or a strength from 0 to 1. `.Centre` on mono returns
   `.Err(.StereoRequired)`.
2. While `job.request()` returns `.Some(req)`, read exactly `req.length` frames from `req.start`.
   Consecutive requests overlap. Keep the source intact and retain the overlap if reading sequentially.
3. Call `job.process(left, right)` with those slices, using `[]` on the right for mono. A wrong
   length, nonfinite sample or magnitude over 10¹⁰ returns an error without advancing.
4. Write the resulting chunk at `chunk.start` for `chunk.first.left.len()` frames. Each part has
   `left` and `right` vectors, with an empty right for mono. Discard the chunk after writing it.
   Output ranges are consecutive, even when the final piece ends inside a window.
5. Report `job.progress()` (0 to 1) and yield between calls. Call `job.cancel()` to discard pending
   overlap and stop. No more ranges will be requested. A running piece finishes before cancellation.

| Method | First | Second | Remainder | Default | Increasing the amount |
| --- | --- | --- | --- | --- | --- |
| `.Hits` | Hits | Tones | Ambiguous sound | 0.25 | Sends more crossings to the remainder |
| `.Centre` | Centre | Sides | Empty | 0.75 | Rejects more off-centre sound |
| `.Repeat` | Background | Foreground | Empty | 0.50 | Sharpens the repeating mask towards a binary decision |

## What the methods can separate

The transform uses a periodic Hann window, a quarter-window hop and overlap-add across pieces.
Left and right share one complex FFT. The last part comes from subtracting the others from the
original samples, so any estimation errors stay in the mix when the parts are recombined.

- **Hits** uses [FitzGerald's median filters](https://www.dafx.de/paper-archive/2010/DAFx10/DerryFitzGerald_DAFx10_P15.pdf)
  over 17 bins and 17 time steps. The squared soft masks apply a margin of `1 + 3 × amount` to the
  competing estimate, adapting [Driedger, Müller and Disch's residual separation](https://www.audiolabs-erlangen.com/content/05_fau/professor/00_mueller/06_projects/90_siamus/2014_DriedgerMuellerDisch_ExtensionsHPSeparation_ISMIR.pdf).
  Ringing drums can look like tones and fast pitch changes can look like hits.
- **Centre** compares the real cross power with the power of the stereo difference in each bin.
  It keeps a weighted mid signal in both channels. Two centred instruments remain together.
- **Repeat** adapts [Rafii and Pardo's REPET](https://zafarrafii.com/Documents/Journals/Rafii-Pardo%20-%20REpeating%20Pattern%20Extraction%20Technique%20%28REPET%29%20A%20Simple%20Method%20for%20Music-Voice%20Separation%20-%202013.pdf).
  In each piece of up to 12 seconds it searches a 12-band beat spectrum for a period from about
  200 ms to a third of the piece. It compares each bin with the median at the same phase in up
  to seven cycles. Without a detected period everything goes to the foreground. A lead that
  repeats with the backing can disappear into it.

## Measurements

The tests build each source separately. Values are improvement in signal-to-distortion ratio
in dB, computed as `10 log10(sum((mix − target)²) / sum((estimate − target)²))` with no realignment
or rescaling. Stereo values average the channels in dB. Higher is better. Zero means the estimate
has as much error energy as the mixture. Results on songs will depend on the mix.

| Test mixture | First | Second | Remainder |
| --- | ---: | ---: | ---: |
| Hits · 30 ms noise bursts, 300/470 Hz tones and hiss | +11.18 | +13.95 | +10.98 |
| Hits · ringing drum, 300–2700 Hz sweep and hiss | +1.33 | +0.66 | +8.93 |
| Centre · moving centre tone, two panned tones and noise with 20% bleed | +25.09 | +26.39 | |
| Centre · two centred tones | 0.00 | 0.00 | |
| Repeat · six 460 ms bass figures under a rising voice-like sweep | +13.95 | +18.70 | |
| Repeat · both sources repeat every 448 ms | 0.00 | −0.03 | |

For Hits, 0.25 gave the highest mean gain across all six targets among 0, 0.125, 0.25, 0.5,
0.75 and 1. For Centre, 0.75 gave the best centre gain in the panned example at steps of 0.125.
For Repeat, 0.5 gave the best gain in the rising sweep at steps of 0.25. The recombination tests
require error power at most 10⁻¹⁰ of input power (−100 dB) on each channel.

A temporary zero-import WebAssembly driver processed three minutes of 48 kHz stereo
(8,640,000 frames) in Node 24.22.3 on a Xeon Platinum 8573C. One run per method after five
seconds of warm-up audio included setup, processing and allocation. The source was already in
memory and contained repeated noise pulses, panned tones and a modulated centre tone.

| Method | Elapsed | Wasm memory beyond source at completion |
| --- | ---: | ---: |
| Hits | 13.89 s | 5.96 MiB |
| Centre | 5.73 s | 3.64 MiB |
| Repeat | 5.64 s | 28.14 MiB |

Working storage depends on the rate and piece size. Hits and Centre process up to 128 hops
per piece. Repeat needs longer pieces to find a period. At 48 kHz even an hour-long job
requests less than 13 seconds at once. These memory figures exclude retaining completed outputs.
