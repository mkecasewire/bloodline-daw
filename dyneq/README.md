# Dynamic equaliser

`dyneq.Device.new(rate)` accepts 8–192 kHz and starts with six disabled
bands. Keep one device per effect instance. Apply controls with
`device.set(index, value)`, then call
`device.process(mut left, mut right)` on equal-length stereo blocks of up
to 4096 frames. Both channels are f32. Processing, setting controls and
resetting allocate nothing. There is no latency.

For a starting point, take `dyneq.preset(index)` and send its `values` in
order. The four presets cover voice boom, harshness, sibilance and muddy
guitars. Each includes the settings of all six bands.

## Controls

The catalogue can take its labels, units, limits and defaults from
`dyneq.params()`. Index a control with `band * BAND_PARAMS + offset`.
Bands count from zero. No catalogue kind number is assigned here.

| Offset | Control | Range |
| --- | --- | --- |
| 0 | On | 0 off, 1 on |
| 1 | Shape | 0 low shelf, 1 bell, 2 high shelf |
| 2 | Frequency | 20–20000 Hz, limited in processing to 49% of the sample rate |
| 3 | Maximum signed gain | −24 to +24 dB |
| 4 | Q | 0.1–18 |
| 5 | Threshold | −80 to 0 dBFS |
| 6 | Ratio | 1–20 |
| 7 | Attack | 0.1–200 ms |
| 8 | Release | 5–2000 ms |

An invalid change returns false and leaves the settings alone. Values
apply immediately on a fresh device and glide over 10 ms during playback.
`reset()` clears the filter and detector history and finishes all glides.

## Response and display

Each detector reads the original input. A low shelf listens to the low
pass, a bell to the unity-peak band pass and a high shelf to the high pass.
The louder side sets one gain for the pair. A half-cycle peak hold bridges
zero crossings. For a level above threshold, the requested change in dB is

```
sign(gain) × min(abs(gain), (level − threshold) × (1 − 1/ratio))
```

Below threshold the target is zero. Attack and release smooth the change
in dB, covering 63.2% of the remaining distance in one time constant.
The release continues after a loud passage. At rest and at ratio 1 the
correction settles to exactly zero. The six filters run in series using
the same bell and shelf responses as the static EQ.

Read `device.reading(band)` for the linked `level_db` and signed
`gain_db`. An unknown band returns none. `device.reduction()` gives the
largest current cut as a positive dB value. Boosting several overlapping
bands can exceed full scale, so allow headroom.
