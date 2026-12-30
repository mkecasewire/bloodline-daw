# Settings that move by themselves

A **motion** moves one setting of an effect or instrument, a volume, a pan or a send while the song plays: a filter that opens and closes every bar,
a pan that wanders, a delay that breathes. The setting keeps its value, and the motion swings around it.

This page answers the questions first, then gives the order of work. Steps 1 and 2 are built, and of step 6 the motions on
volume, pan and sends. The other steps are proposals.

## Decisions

| Question | Answer |
|---|---|
| Where it lives | On what it moves: the device, the send, the track or the main track. At most one for each control |
| What the setting's own value means | The middle of the swing, whether a hand or an automation lane gives it |
| Unit of the depth | The length of the slider, so a filter moves in octaves |
| Clock | The place in the song, never a clock of its own |
| Rate | Once for each step of 64 frames. The device, or a straight line for a level or pan, smooths between steps |
| Outside the range | The value stops at the end of the slider |
| Circles | Impossible for motions in time with the song. A motion that follows a sound uses the rules for keys |

## Where it lives

`Device.motions` holds them, sorted by setting. Three places were possible.

- **The song.** One source could move anything. But a copied track would share a source with the original, and deleting one
  would leave a hole somewhere the user is not looking.
- **The track.** Copying a track works, but copying or moving one effect loses its motion or needs a rule for it.
- **The device.** Copying, moving, freezing, deleting, undo and swapping tracks as files already treat a device as a
  whole, so a motion goes wherever its setting goes. This needs no new code.

What it costs: one source cannot be drawn once and used for five settings. For everything in time with the song that is
no loss to the ear, because two motions with the same shape and length are always at the same place. Changing five at once
is the inconvenience. If it hurts, "copy this motion to…" answers it without shared sources.

The same holds for the rest of a track. `Send.motions` has that of its level, `Track.motions` those of volume and pan, and
`Project.main_motions` that of the main volume. A copied track or send takes them along, and a removed one leaves nothing.
They stay live on a frozen track, like the volume and pan themselves.

## How it is stored and copied

```
Motion { param: u32, shape: u32, beats: f64, depth: f64, seed: u32, steps: Vec<f64> }
```

`param` is the setting's place in `catalog/`. `shape` is 0 sine, 1 triangle, 2 rising, 3 falling, 4 square, 5 steps, 6 random. `beats` is the
length of one round, from a sixteenth (0.25) to 128. `depth` is the most it moves the slider either way, from 0 to 1.
`steps` has up to 32 values from -1 to 1, each for an equal part of the round. `seed` picks the random values, one for each
round.

Saved files get version 16 (open pull requests hold 12 to 15), because older versions would drop the field without a word. A file is refused when a motion
names an unknown setting, two move one setting, or a number is out of range. A project holds up to 512.

The plan has them in one table before the notes and cells of the launcher, which is there in a short plan too. So starting, changing or
stopping a motion is as cheap as turning a knob. The table has no count in the header, because that would move every other
part of the plan: it fills the space that is left.

## With automation and a hand on the knob

For each step, in this order:

1. Take the stored value of the setting.
2. If the setting has a lane, take the lane's value instead.
3. Turn that into a place on the slider from 0 to 1, add `depth × shape`, stop at 0 and 1, and turn it back into a value.
   A switch or choice is rounded.

A hand on the knob changes the stored value, so the middle of the swing follows the hand and nothing fights it. With a
lane the knob stays locked, as today, and the motion rides on the lane. Adding in values instead of slider places was
rejected: ±1,000 Hz is nothing at 10 kHz and everything at 200 Hz.

The scale of a slider therefore is no longer a matter of the screen alone. It moves from `app/` to `catalog/`, where the
engine and the app read the same formula.

For a level, the slider is the one of the track list, on which the square root of the gain counts and 0 dB lies at 71%. The
fader of the mixer shows the same swing on its own scale. A level set above the end of its slider is not pulled down.

## Jumps without a click

A setting of a device glides for 20 ms, but a volume would jump within one step. So a jump of a level or a pan becomes a slope
over the 10 ms **before** it: the new value is there on the beat, and a drum hit on the beat stays whole. The slope is part
of the formula and not a filter with a memory, so every place in the song still has one value.

## Rate and cost

The engine already ends its steps at multiples of 64 timeline frames, 1.3 ms at 48 kHz, and sets automated devices there.
Motions do the same, so the result does not depend on the size of the audio blocks.

Measured in Node 22 on a shared cloud machine: 8 tracks with 32 equalisers, in blocks of 128 frames, which last 2,667 µs.
Each motion moves a frequency, gain or Q, so the time includes the filters that follow it.

| Motions | Median block | Per motion and step |
|---|---|---|
| 0 | 95 µs | |
| 32 | 139 µs | 0.7 µs |
| 128 | 217 µs | 0.5 µs |
| 384 | 407 µs (15% of the block) | 0.4 µs |

50 motions on the volume and pan of 25 tracks, among them steps and random values, raise the median block from 14 to 34 µs.

Setting devices for every sample would do that work 64 times as often. By that sum, not by a measurement, one motion would
cost about 2% of a processor core instead of 0.03%, and 128 motions would not fit in the time there is.

A device glides to a new value in 20 ms, which hides the steps. It also rounds off fast motions, and that limits the
shortest round to a sixteenth. Movement at audio rate, as in FM, belongs inside an instrument and not here.

## In time with the song

The place in a round is `beat / beats` without its whole part, with `beat` counted from the start of the song. Nothing is
carried from one step to the next. That settles most questions:

- **Loop:** the round starts again from the place where the loop starts. It is seamless if the loop holds whole rounds.
- **Seek:** the motion is at once where it would have been.
- **Tempo:** it follows, because it counts beats.
- **Export, stems, freezing, bouncing and plugins:** each renders the same song places, so all agree with playback.
- **Stopped:** while the sound rings out or a note is played by hand, the motion runs on from the playhead.

The price is that a motion cannot start with a note or run free of the song. Both come later as other kinds.

## What the user sees

Right-click a setting and choose **Move by itself**. It starts with a sine of one bar and a quarter of the slider, and a
panel opens beside it with the shape, the length and the amount. **Stop moving** removes it.

On the slider, a blue band shows how far the setting swings, the black handle shows its own value, which can still be
dragged, and a red mark shows where it is now. The name is blue, as for an automated setting. A switch or choice has no
room for a band; there the blue name is the only sign.

## Limits and circles

A motion in time with the song reads only the song's clock, so it cannot be part of a circle. Motions do not move
other motions. A motion that follows a sound (step 3) reads the sound of a track, as a sidechain does, so it uses
`fed_by` and `run_order` and is refused under the same conditions.

## Order of work

1. **An LFO on any setting** (built): session, plan, engine, panel.
2. **Steps and random** (built): a row of up to 32 values, and random values that depend only on the place in the song and a stored
   seed, so an export repeats what was heard.
3. **Follow a sound:** attack, release and the track to follow, with the key table of `engine/keys.blood`.
4. **Drawn shapes:** points within one round, edited with the automation lane's curve.
5. **Free time and note starts:** a length in seconds, and a round that starts with each note, for each voice in `synth/`.
6. **Copy a motion** to other settings. Motions on volume, pan and sends are built.

Each step adds a shape or a field and so a file version. None changes what an earlier file sounds like.

## Situations that could break it

| Situation | What must happen | Checked |
|---|---|---|
| A loop whose length is not a whole number of rounds | The value jumps at the wrap and the device glides over it | test |
| A seek into the middle of a round | The first step already has the right value | test |
| Blocks of 7, 64, 128 or 4,096 frames | The same samples | test |
| The base value at the end of the slider | Half of the swing is flat. Never out of range | test |
| A lane and a motion on one setting | The motion rides on the lane | test |
| A knob turned while it moves | No return to the old value, no whole plan | test |
| The motion is removed while playing | The setting glides back to its own value | test |
| A motion on a switch or choice | Whole numbers only | test |
| A setting that is 0 on a slider in octaves | 0 has its own part of the slider, as in the app | test |
| A damaged file: unknown setting, two on one, NaN, depth 9 | Refused, and the open project stays | test |
| An older version of Bloodline opens the file | It refuses it by its version | test |
| Changing a motion on a frozen track | Refused, like any other change to its devices | test |
| Copying a track or an effect | The copy has its own motion at the same place in the round | test |
| An effect that is switched off | Its motions are not in the plan | test |
| A setting that moves changes the delay of its effect | As with automation: the delay is that of the device, not of the setting | by design |
| An effect behind one with latency | The motion leads the sound by that latency, as automation does today | known gap |
| A sound saved under "My sounds" | It holds settings only, so the motions of a device are not saved with it yet | known gap |
| Steps and squares on a volume | No click, and the new level on the beat | test |
| A muted or silenced track with a motion | Stays silent, and comes back where the motion is | test |
| A motion on the volume of a track in a stem export | The files still add up to the mix | test |
| The volume of Main in a stem export | Left out, as its fader is | test |
| Random values in a loop, a seek and an export | The same as the first time | test |
| Hundreds of motions | At most 512, see the cost above | measured |
