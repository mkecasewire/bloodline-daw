# Spectrogram

Build the standalone analyser from the repository root, with the compiler and
LLVM tools from AGENTS.md. The normal app build is separate.

```sh
mkdir -p dist
blood build spectro --cdylib --target wasm32-unknown-unknown -o dist/spectro.wasm
python3 -m http.server 3000 --bind 127.0.0.1
```

Open [the local viewer](http://127.0.0.1:3000/tools/pages/spectrogram.html).
The viewer decodes at 48 kHz and shows channel one. No audio leaves the browser.

## From Blood

Call `spectro.levels(samples, view, mut output)` with one channel and a
`spectro.View`. The origin and column width (`step`) are in sample frames,
including fractional frames. For neighbouring tiles keep the origin and step
fixed and advance `first` by the tile width in columns. The rows are linear,
logarithmic or mel from 20 Hz to Nyquist. Output is row-major dBFS from low to
high frequency. A full-scale sine reads about 0 dB and the floor is −120 dB.

A Hann window spans at least 10 ms and normally four columns, rounded up
to a power of two and capped at 8192 samples. The overview retains the
strongest energy per frequency across windows with at least 50% overlap.
At high time magnification, low frequencies cannot be resolved more finely
than the window allows. The display interpolates between bins. A local
peak correction improves the frequency and level of isolated tones. The
recording is padded with silence at either edge.

## From the browser

Compile `dist/spectro.wasm` as a WebAssembly.Module. Import `spectrogram`
from `web/spectrogram.js` and call it with `{ module, samples, rate, bytes }`.
Pass a disposable Float32Array. Its underlying buffer transfers to the
worker. The cache limit in bytes counts retained RGBA pixels, separate
from the source, one active tile and scratch space.

Call `view.show({ first, end, step, rows, scale }, draw)` on changes to the
view. The end column is exclusive. Use 0, 1 or 2 for linear, log or mel.
The default tile width is 64. Draw receives a global column and a
Uint8ClampedArray for ImageData. Paint at the returned column minus the
first visible column. The canvas clips both edges. High frequencies are at
the top. Light to dark covers −96 to 0 dB. Call `view.close()` on replacement
or dismissal to reclaim the worker, source and cache.
