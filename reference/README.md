# Matching a reference

Work offline with stereo samples. For mono, supply the same slice twice. The mix and reference can have different sample rates and lengths.

```blood
let profile = reference.measure(ref_rate, ref_left, ref_right)?
let settings = reference.suggest(rate, left, right, profile.target(), 75.0)?
let preview = reference.render(rate, left, right, settings)?
```

Use `Analyzer.new(rate)?`, repeated `a.feed(left, right)?` and `(move a).finish()` to measure in pieces. Once the reference is measured its audio can be released. Fitting needs the original mix for up to five trial renders. The returned settings contain no audio.

* Start with the default equaliser, compressor and limiter, in that order. Each row of `settings.controls()` gives the device kind, parameter index, value and a short explanation. Leave the chain bypassed when `enabled` is false. If `trim_db` is negative, set a fader after the limiter to that value. The compressor's makeup control can only raise the level.
* Change the settings and render again to hear edits. The returned samples have their original length with the limiter delay removed. For comparison, multiply the original channels by `before_gain` and the preview channels by `after_gain`. These gains only turn down the louder version. Keep them out of the mix.
* Amount runs from 0 (bypass) to 100 (full suggestion). EQ moves at most 3 dB per band. The compressor gently reduces excess peak-to-loudness difference. Stereo width is measured as the RMS side fraction and is left alone.

## Targets without a recording

Use `reference.preset(.Warm)` in place of `profile.target()`. Each preset aims for −14 LUFS integrated, −1 dBTP or lower and a 12 dB peak-to-loudness difference. The four numbers describe relative dB per third octave.

| Preset | Bass | Low mids | High mids | Treble |
| --- | ---: | ---: | ---: | ---: |
| Streaming | unchanged | unchanged | unchanged | unchanged |
| Balanced | 0 | 0 | 0 | 0 |
| Warm | +2 | +1 | −1 | −2 |
| Bright | −2 | −1 | +1 | +2 |

## Measurement and limits

Every 200 ms, average the meter's smoothed spectrum powers around the four default EQ bands. Skip windows below −60 dBFS RMS or more than 30 dB below the loudest window. A band below −65 dBFS or more than 30 dB below the strongest band is excluded from matching. These gates guard against boosting a noise floor. They cannot distinguish loud noise from music. Integrated loudness uses the meter's own BS.1770 gates. Silence and clips without a complete 400 ms loudness reading stay unchanged.

The limiter controls sample peaks. Fitting checks the meter's oversampled true peak and lowers the ceiling or trims the output as needed. Peak safety takes precedence when a loudness target cannot be reached, for example at the 24 dB makeup limit. Recheck levels after manual edits.

The synthetic shelf test changes the default 100 Hz and 8 kHz shelves by −2.5 and +2.5 dB. After matching, all four measured bands must be within 0.8 dB of the original. The streaming test includes a burst whose peaks fall between samples and requires loudness within 0.5 LU and peaks at or below −1 dBTP.
