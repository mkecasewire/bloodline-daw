# Tuning a keyboard

Prepare frequencies once outside the audio thread. A table holds 128 optional values
in Hz, indexed by the original MIDI note number. A missing value means silence.

```blood
let scale = tuning.read_scl(scale_bytes)?
let map = tuning.read_kbm(map_bytes)?
let hz = tuning.frequencies(scale, map)?
```

Without a map, use `tuning.KeyboardMap {}` for one degree per key, with degree
zero at key 60 and A4 (key 69) at 440 Hz. To put the unison at 256 Hz instead,
use `tuning.KeyboardMap { reference: 60, hz: 256.0 }`. The reference may be outside
the playable range but must have a degree in the repeating pattern.

## Files

- [Scala scales](https://www.huygens-fokker.org/scala/scl_format.html) start with
  a description and count. The implicit unison is omitted. Integers and fractions
  are ratios, while decimal points indicate cents. The last entry defines the
  period, which need not be an octave. A zero-entry file can be read but has no
  period for constructing a keyboard.
- [Keyboard maps](https://www.huygens-fokker.org/scala/help.htm#mappings) give the
  pattern size, first and last keys, middle key, reference key, reference frequency,
  formal octave and pattern entries. An `x` or an omitted trailing entry is a gap.
  Pattern position zero falls on the middle key. Each repetition adds the formal
  octave in scale degrees, or the scale size if the octave field is zero. A size of
  zero selects a linear map. Both negative degrees and descending patterns work.
- Each file is limited to 1 MiB, 4,096 degrees or map entries and 4,103 non-comment
  lines including blanks. Text is UTF-8 with a Windows-1252 fallback for older files.
  Ratio components are positive u64 values, map degrees are signed i32 values, and
  cents use ordinary decimal notation. The reader handles one map at a time.
  A table with a zero, infinite or otherwise unrepresentable frequency is refused.

## Built-in scales

`tuning.equal(n)` returns an optional scale for every integer from 5 through 53.
For quarter tones choose 24. `tuning.temperament(kind)` builds a twelve-note scale
with C at degree zero.

| Kind | Construction |
| --- | --- |
| `.Just` | Pure major thirds above and below F, C, G and D, giving F♯ at 45/32 and B♭ at 9/5 |
| `.Pythagorean` | Pure fifths from E♭ through G♯ |
| `.QuarterComma` | The same chain with each fifth narrowed by a quarter of the syntonic comma |
| `.WerckmeisterIII` | Divide the Pythagorean comma among the fifths starting on C, G, D and B |
| `.KirnbergerIII` | Divide the syntonic comma among C, G, D and A, with the remaining correction on F♯ |
| `.Vallotti` | Divide the Pythagorean comma among six fifths starting at F |

The historical choices follow [Akoustik Piano, section 9.5](https://docs.native-instruments.com/pdf-guides/Akoustik_Piano_English.pdf#page=38).
All pitches are computed from intervals. Run `blood test tuning/` for examples and
checks against independently calculated frequencies.
