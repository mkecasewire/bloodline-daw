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
