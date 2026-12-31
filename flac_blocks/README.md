# FLAC blocks

A copy of the `flac` package of [Blood](https://github.com/anomalyco/blood) 0.0.24, under its [MIT licence](LICENSE),
without its tests. `flac/` and `engine/` use it in place of the original because of one thing: the original multiplies
and adds with a single rounding (`fma`). WebAssembly has no instruction for that, and the function that stands in for it
took nine tenths of the time of packing and unpacking.

Changed here:

- `subframe.blood`: the predictions of the decoder multiply and then add. All numbers there are whole and small enough
  that nothing is rounded, as the comments in that file show.
- `lpc.blood`: `autocorrelation` uses `add_product`, which gives the same bits as `fma` from ordinary steps.

Files packed with this copy are the same, byte for byte. When a later Blood no longer needs this, delete the folder and
write `source: .Blood` in `flac/package.blood` and `engine/package.blood` again.
