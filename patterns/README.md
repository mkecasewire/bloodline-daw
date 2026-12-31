# Pattern ideas

Use `patterns.style(index)` for the menu name and time signature of each index below
`patterns.STYLE_COUNT`. Generate a phrase off the audio thread, then offer each list as
a separate track. The caller owns the project and undo.

```blood
let options = patterns.Settings {
    style: 12, bars: 8, tonic: 2, mode: .Dorian,
    density: 60, complexity: 70, humanise: 25,
}
let .Some(idea) = patterns.generate(options, 151) else { return }
let alternative = idea.another(.Melody, 152)
```

- The four chronological lists are `drums`, `chords`, `bass` and `melody`. Copy
  `start`, `length`, `pitch`, `velocity` and `mute` directly into `notes.Note`. Times
  are quarter notes, pitches are MIDI numbers and velocity is linear in 0–1.
  Equal pitches never overlap within a list.
- The tonic is a pitch class from 0 (C) to 11. Modes are Major, Minor (natural),
  Dorian and Mixolydian. `degrees` gives the scale degree of each bar's chord,
  starting at zero. Chords choose the closest closed inversion in MIDI 48–71.
  Bass plays the root or fifth in 36–47 exactly once per kick, at the same time.
  The melody answers a short motif in the second half of every bar. Its inclusive
  range must contain at least 12 consecutive MIDI pitches.
- Drum pitches are 36 kick, 37 side stick, 38 snare, 42 closed hat and 45, 47,
  50 toms. Each fourth bar and the final bar have a fill. For a custom lane,
  `euclidean(steps, pulses, rotation)` returns a hit mask starting on the first
  step before rotation. Positive rotation shifts hits later. Use 1–1024 steps
  and 0–steps pulses.
- Choose 1–16 bars. Each percentage is 0–100. Density adds optional attacks,
  retaining the basic accents at zero. Complexity changes ghost notes, fills,
  cross-stick pulses, harmony, bass choices and melodic leaps. Humanise adds
  up to 5/256 beat of timing variation and 12/128 of velocity variation.
  Style swing remains at zero humanisation. Invalid settings return `.None`.

`idea_line` writes one part in any of the `IDEA_STYLES`. The last fifty are the written beats of `meter_beats.blood`, in 5/4, 6/8, 7/8
and 12/8: below a density of 50 their quiet version plays. `idea_styles_for(top, bottom)` puts the styles in a time signature first.
Add styles at the end, so that the others keep their numbers.

`drum_part(style, human, bass, part)` writes the drums of one part of a song in bars of any time signature, for
styles below `DRUMMER_COUNT` (`drummer_name`). Give each `DrumBar` its start, signature, accents and fastest tempo;
`drum_manner` suggests from a part's name how it is played. Notes are in beats of the song, in order. Two hands and two
feet can play them, also across parts: each hand rests `HAND_S`, the kick `KICK_S` and the pedal `PEDAL_S` seconds
between hits.

The generator uses its own counter-based SplitMix64 mixer. Each decision has a
fixed integer address. Times and velocities divide integer counts by powers of
two, so playback settings and floating-point library versions cannot change
the notes. Keep the original settings and unsigned 64-bit seed plus the part
and variation seed for each call to `another`. Variations retain the original
harmony and kick timing. When a draw would repeat the chosen part exactly,
the first accent changes. Stored snapshots guard sequence compatibility.
