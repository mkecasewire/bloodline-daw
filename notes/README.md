# Editing notes

Pass a borrowed list of notes to an edit and use the returned vector as the replacement selection.
The caller owns project state and undo. For example, quantise the starts of selected notes to swung
eighths while leaving anything within 0.01 beats alone.

```blood
let edited = notes.quantise(selection, step: 0.5, swing: 1.0 / 3.0, window: 0.01)?
```

Every edit validates its input. Handle `Invalid.BadNote`, `Invalid.BadSetting` and `Invalid.TooLarge`
without changing the selection. An empty result is valid, for example after transposing every
note out of range.

- Times are quarter-note beats. Starts are at least zero and lengths at least `MIN_LENGTH`
  (1/960 beat). Starts and lengths are each limited to one billion beats for precision.
  Inputs outside these bounds, pitches outside 0–127, velocities outside 0–1 and all non-finite
  numbers are refused. Edits drop voices that leave the MIDI range, clip velocities to 0–1,
  and respect the minimum length even when that extends a note slightly.
- Edits keep input order unless they need a particular order. Legato and overlap removal return
  chronological order. Chords run low to high. Sorts preserve ties. Muted notes participate in edits
  and retain their flag. Key and chord detection ignore muted and zero-velocity notes.
- Grid spacing is in beats. Triplet multiplies it by 2/3 and dotted by 3/2. The resulting
  step must be at least two ticks. Swing (0–0.5) delays odd lines by that fraction of the step.
  Window is the inclusive distance in beats from the nearest line. Both settings default to zero.
  Start keeps duration, End keeps onset, Both projects the edges independently. If they collide
  the end moves to the next line with room for one tick. Strength (0–100) blends with those targets.
- Humanise takes maximum absolute offsets in beats and velocity units. Its seed and the arpeggiator
  seed apply in list order. Each invocation starts a new generator.
- For `snap` and `move_steps`, the tonic is a pitch class from 0 (C) to 11 (B). For `scale_chord`
  supply a tonic **note** including octave and a signed degree, with zero for the tonic. Inversions
  start at zero and must be less than the number of voices. Spread is the extra octave count between
  adjacent voices. Voices always rise: a blues seventh doubles the tonic, so its inversions move a
  repeated pitch up another octave. Chord detection matches exact pitch classes, preferring a root
  in the bass and then searching upwards. Call `ChordName.text()` for a symbol such as C/E.
- Key suggestions require three distinct sounding pitch classes and at least 75% of duration
  weighted by velocity in the candidate scale. Confidence is the weighted mean fit of those
  notes across the whole selection. The tonic scores 1, third and fifth 0.85, other scale
  tones 0.7 and outside tones 0. Up to three major or natural minor candidates are returned.
- Arpeggios span the earliest start through the last end. Rate is beats per note (at least one
  tick), gate is 0–1, and 1–11 octaves includes the original. Random samples with replacement. The
  last gate is trimmed to the selection, and a remainder under half a tick gets no note. The
  expanded pool and the output are each limited to a million entries to bound memory.
- Legato extends or trims to the next onset, leaving the final chord alone. Starts less than one
  tick apart count as one chord. Overlap removal trims only the same pitch. Starts less than one
  tick apart on that pitch keep the earliest, with input order deciding ties. Reverse mirrors the
  full selection. Time scaling uses beat zero as its origin. A velocity ramp uses the earliest and
  latest starts, giving notes in a single chord the first velocity.

Run `blood test notes/` for examples and random selections. Run `blood bench notes/`
to measure quantising both edges of 10,000 notes independently of compiler and test startup time.

## Shaping a selection

The menu can pass a borrowed selection to these functions. Times and step sizes are in beats.
Velocity changes are additive unless described as multipliers. Include muted notes and keep their
mute flags. Chords use the same rule as `legato`. A chord includes starts strictly less than one
tick from its first start. Equal pitches keep their order.

| Menu name | Call | Settings, ranges and suggested defaults |
|---|---|---|
| Strum | `strum` | `Strum` defaults to Up, span 0.05, curve 1, change 0. Choose Up, Down or Alternate. Span 0–1 billion, curve 0.25–4, change −1–1. |
| Repeat | `repeat` | `Roll` defaults to count 2, curve 1, change 0, pitch 0. Count 2–32, curve 0.25–4, final velocity change −1–1 and final pitch change −127–127 semitones. |
| Flam / Drag | `grace` | `Grace` defaults to count 1, spacing 0.0625, strength 0.5. Count 1 or 2, spacing one tick to 1 billion, multiplier 0–1. |
| Echo | `echo` | `Echo` defaults to 3 copies, distance 0.5, fade 0.5, pitch 0. Count is a non-negative integer, distance one tick to 1 billion, multiplier 0–1 and pitch per copy −127–127 semitones. |
| Mirror | `mirror` | Pivot 0–127 (60). Use `.None` for semitones by default or `.Some((tonic, scale))` with tonic 0–11 and any `Scale`. |
| Rotate | `rotate` | Signed step count (1), step size (0.25) and window length (4). Each window is one tick to 1 billion beats. Step size is one tick to the window length. |
| Thin | `thin` | `Keep.Every(2)` by default, stride at least 1. Alternatively use Strongest or Random with a share 0–1 (0.5) and a 64-bit seed for Random (0). |
| Double | `thicken` | Signed interval −127–127 semitones (+12). Zero makes no change. |
| Strength | `strength` | `Strength` defaults to middle 0.5, factor 1, floor 0 and ceiling 1. Middle, floor and ceiling 0–1, floor at most ceiling. Factor is finite and non-negative. |
| Length | `lengths` | `Length.Set` one tick to 1 billion (1), `Scale` positive finite factor (1), or `ToNext` share 0–1 (0.9). |
| Take voice | `take_voice` | Count from 1 at the bottom or −1 at the top (default). Any nonzero signed rank, omitting chords without that voice. |
| Split at key | `split_at_key` | MIDI key 0–127 (60). Returns the two lists below and at or above that key, in input order. |
| Join touching | `join_touching` | No settings. Merge touching or overlapping notes of the same pitch and mute state in time order. Keep the first velocity. |
| Smooth chords | `smooth_chords` | Inclusive low and high MIDI keys 0–127 (36 and 84). Low must be at most high. |

Strum delays the strings following the first and changes velocity linearly by rank. Alternation
advances on chords of two or more notes. Repeat reserves one tick per slice and refuses a note too
short for that. Curve 1 gives even spacing. Smaller curves speed up, larger ones slow down.
A flam or drag omits only the grace notes that would cross beat zero. Echo multiplies the velocity
at each step and stops when it leaves MIDI range. These expansions group each original with its
generated notes. Other edits keep input order except Join touching.

Scale mirror snaps the pivot and notes to the nearest scale degree before reflection. Rotate wraps
each start inside its own window, counted from beat zero. Thin starts with the first note for Every,
rounds shares to the nearest count, and breaks velocity ties by input order. Random shuffles indices
with Blood 0.0.24's seeded generator and restores input order. Length to next keeps the last chord.

Smooth chords matches voices low to high and sums absolute semitone differences, comparing as many
voices as both chords have. It keeps an in-range first chord and uses dynamic programming to find the
lowest total motion over all later inversions and octave shifts. Each note keeps its pitch class,
velocity and timing. If no voicing fits, the edit returns `Invalid.BadSetting`. When the
requested range forces more motion than the original, it returns the legal sequence with the least
movement.

The selection and each expansion are limited to one million notes. The size is checked before
allocating the output. A start or length above one billion beats gives `Invalid.TooLarge`.

## Groove transfer

A groove is a repeating bar anchored at beat zero. Choose the bar length in
quarter-note beats and 1–1024 equal steps, each at least two ticks long.
For example, to copy eighth-note timing from a 7/8 part and half its accents:

```blood
let groove = notes.groove_from_notes(source, 3.5, 7)?
let edited = notes.apply_groove(selection, groove, time: 100.0, strength: 50.0)?
```

Use `groove_from_hits` with the same arguments for audio onsets. Pass a list
of `Hit { beat, strength }` with strength from 0 to 1. Both functions assign
each event to the nearest step, including early downbeats from the preceding
bar. Ties go to the later step. Save the returned `Groove` with `std.json`.
Each step holds the average shift in beats and average strength. An empty
step leaves the destination alone. For a calculated groove, list
`GROOVE_NAMES` and call `groove_preset(index, beats, count)` with a zero-based index.

Time and strength are independent percentages from 0 to 100. Each moves
the destination by the difference between the two step averages, preserving
variation between bars. Using a part's own groove therefore leaves it unchanged.
The optional random percentage reduces the amounts by up to that share, once
per distinct onset in time order, using the supplied seed. Use zero
for no randomisation. The seed defaults to zero and both transfer amounts to 100%.

Chords move together. Each onset can use half the available gap to its
neighbours, leaving one tick where possible. A note that would newly overlap
the next on its key is shortened. Existing overlaps are left for the caller's
overlap edit. Input order and mute flags are preserved.
