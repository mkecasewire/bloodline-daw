# Settings that move by themselves

A **motion** moves one setting of an effect or instrument, a volume, a pan or a send while the song plays: a filter that opens and closes every bar,
a pan that wanders, a delay that breathes. The setting keeps its value, and the motion swings around it.

This page answers the questions first, then gives the order of work. All steps are built, except
for a length in seconds in step 5.

## Decisions

| Question | Answer |
|---|---|
| Where it lives | On what it moves: the device, the send, the track or the main track. At most one for each control |
| What the setting's own value means | The middle of the swing, whether a hand or an automation lane gives it |
| Unit of the depth | The length of the slider, so a filter moves in octaves |
| Clock | The place in the song, never a clock of its own. With "Start with each note", the age of the note |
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
is the inconvenience. **Copy motion** and **Paste motion** answer it without shared sources.

The same holds for the rest of a track. `Send.motions` has that of its level, `Track.motions` those of volume and pan, and
`Project.main_motions` that of the main volume. A copied track or send takes them along, and a removed one leaves nothing.
They stay live on a frozen track, like the volume and pan themselves.

## How it is stored and copied

```
Motion { param: u32, shape: u32, beats: f64, depth: f64, seed: u32, steps: Vec<f64>,
         points: Vec<f64>, notes: bool, track: u32, attack: f64, release: f64 }
```

`param` is the setting's place in `catalog/`. `shape` is 0 sine, 1 triangle, 2 rising, 3 falling, 4 square, 5 steps, 6 random, 7 following a sound, 8 drawn, and 9 to 15 what is
played. `beats` is the
length of one round, from a sixteenth (0.25) to 128. `depth` is the most it moves the slider either way, from 0 to 1.
`steps` has up to 32 values from -1 to 1, each for an equal part of the round. `seed` picks the random values, one for each
round.

`points` has up to 32 pairs of a place in the round and a value, in order. `track` is what shape 7 follows, at the speed of
`attack` and `release`, and its `depth` goes from -1 to 1. A motion keeps the values of the other shapes for later.

Saved files have version 16 for the first seven shapes, 23 for the next two and 115 for what is played, because older versions would drop the field without a word. A file is refused when a motion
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

50 motions on the volume and pan of 25 tracks, among them steps and random values, raise the median block from 14 to 34 µs. If all
of them follow a track it goes from 17 to 39 µs, and with drawn shapes of eight points from 16 to 36 µs. Four synths with eight
held notes each take 202 µs, 312 µs with the cutoff moving for each of the 32 notes, and 370 µs with three settings moving.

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

The price is that such a motion cannot run free of the song.

## Following a sound

The engine measures the peak of the followed track in every step of 64 frames, where a sidechain takes it: before the fader,
so neither **M** nor **S** nor the volume counts. Attack and release smooth it, and the square root of the result, from 0 to
1, times `depth` moves the slider. So a track at -12 dB moves it half way.

- The level is used one step (1.3 ms) later. The order of the tracks therefore does not matter, and the result is the same for
  every block size.
- A device on the followed track itself hears it before its effects. Everything else hears it after them.
- The level starts from silence at play and after a seek, and goes on through a loop and a new plan.
- A stem or a frozen track brings the followed track along without its sound.

## What is played

Shapes 9 to 12 are the modulation wheel, the pressure, the pedal and the pitch wheel; 13 to 15 are the strength, the key and a
random value of each note. They come from the instrument on the track of the control, so no source has to be chosen, and a
copied track plays its own. On a track without an instrument they rest. Their `depth` goes from -1 to 1.

- Hands and song count together: the higher of two wheels or pressures, the sum of two bends.
- The engine reads them once for each step of 64 frames, so a note moves an effect at most one step after it starts.
- Strength, key and random values belong to each voice where `catalog.moves_with_notes`; `Motion.notes` is then set. All else
  follows the last note, and rests until the first one after a start or a seek.
- The random value comes from the seed, the key and the place of the note in milliseconds, so an export repeats it. Notes
  played by hand are counted instead.
- A macro cannot have them, because its movement is worked out before the engine plays. The pedal is not recorded. A frozen track and
  one with a plugin have no player in the engine, so `can_be_played` is false there, and `can_freeze` leaves out a track whose
  volume, pan or a send is played.

## Drawn shapes

Straight lines join the points. Before the first and after the last the value stays level, so a shape whose ends differ
jumps, with the slope below for a level or pan. The panel has its own small drawing, because a round is not a place in the song and
the automation lane works in beats of the song. Points hold on to sixteenths of the round, and **Alt** lets go.

## With each note

A round starts when the note starts, for each voice, and repeats while it sounds. Only settings that every voice has for itself can do this
(`catalog.moves_with_notes`): tune, cutoff, resonance, levels and the like of the synth, the sampler, FM, the wavetable and SF2 or SFZ
sounds. A setting that all voices share, and the drums, organ, piano, strings and granular, have none. Random values depend on the
key as well, so a chord spreads out and an export still repeats what was heard.

## What the user sees

Right-click a setting and choose **Move by itself**. It starts with a sine of one bar and a quarter of the slider, and a
panel opens beside it with the shape, the length and the amount. **Stop moving** removes it. **Copy motion** and **Paste
motion** give the same movement to another setting, with the same amount in slider length.

On the slider, a blue band shows how far the setting swings, the black handle shows its own value, which can still be
dragged, and a red mark shows where it is now. The name is blue, as for an automated setting. A switch or choice has no
room for a band; there the blue name is the only sign. A motion that follows a sound or starts with notes has no red mark,
because only the engine knows its value. The curve of the equaliser moves with the marks; its handles stay at the settings.

## Limits and circles

A motion in time with the song reads only the song's clock, so it cannot be part of a circle. Motions do not move
other motions. A motion that follows a sound reads the sound of a track, as a sidechain does, so it is refused where a
key would be (`fed_by`). An instrument cannot follow its own track, but its effects and its volume can.

## Order of work

1. **An LFO on any setting** (built): session, plan, engine, panel.
2. **Steps and random** (built): a row of up to 32 values, and random values that depend only on the place in the song and a stored
   seed, so an export repeats what was heard.
3. **Follow a sound** (built): attack, release and the track to follow.
4. **Drawn shapes** (built): points within one round.
5. **Note starts** (built): a round that starts with each note, for each voice in `synth/`. A length in seconds is not built.
6. **Copy a motion** to other settings (built), and motions on volume, pan and sends (built).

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
| A sound saved under "My sounds" | It keeps its motions, except for those that follow a track of the song | test |
| The followed track is deleted | The motion ends with it, and undo brings both back | test |
| A circle through a motion, a key, a group or a return | Refused, in a file too | test |
| A followed track with latency | The motion is late by that latency | known gap |
| Steps and squares on a volume | No click, and the new level on the beat | test |
| A muted or silenced track with a motion | Stays silent, and comes back where the motion is | test |
| A motion on the volume of a track in a stem export | The files still add up to the mix | test |
| The volume of Main in a stem export | Left out, as its fader is | test |
| Random values in a loop, a seek and an export | The same as the first time | test |
| Hundreds of motions | At most 512, see the cost above | measured |
