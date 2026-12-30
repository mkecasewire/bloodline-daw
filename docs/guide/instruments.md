# Choose an instrument

[First song and guide index](README.md) · [Writing notes](notes.md) · [Mixing](mixing.md)

An ordinary track can have one instrument. It plays the track’s notes.
Recordings on the same track pass through the same effects. Groups, returns
and Main mix other tracks and can’t play instruments.

## Pick a sound

1. Press **Alt+Shift+T** for a new instrument track. For an existing track,
   choose **Instrument** in its track menu, or click **FX** then **Instrument**.
   The little keys beside **FX** reopen an existing instrument.
2. Choose a kind of instrument. If one is already there, click its name to switch.
   **Replace instrument** discards the old settings and file assignments.
   **Cancel** keeps them.
3. Click the sound name to see the presets. In a long list use **Earlier sounds**
   and **More sounds**. **Previous** and **Next** step through the sounds.
4. [Write notes](notes.md) or [play the instrument](playing.md) to hear it.
   Click **On** to silence it and **Off** to bring it back.

Drag a slider, or double-click its value, type and press **Enter**. You can also
use **Tab** to reach a control and the arrows to adjust a slider. Hold **Shift**
for smaller steps. **Earlier** and **More** show other settings.

**Modified** means the settings no longer match a preset. Choose **Replace sound**
to discard those edits when switching presets. **Undo** takes back a whole
preset change or drag.

**Remove instrument** leaves the notes and effects in place. The notes stay
silent until you choose an instrument again.

## Synths and keyboards

- **Synth** mixes two oscillators and noise. Choose **Saw**, **Pulse**, **Triangle**
  or **Sine** for each oscillator. Pulse width only affects a pulse wave.
  Lower **Cutoff** for a darker sound. The filter envelope changes the tone
  over time. The amplitude envelope changes the loudness.
- **FM synth** uses four oscillators called operators. **Two pairs**, **Three mods**
  and **Stack** change which operators alter the pitch of others. **Additive**
  mixes the four directly. Try changing one operator’s ratio for a different tone.
- **Wavetable** moves through a set of wave shapes. Each oscillator shows its table as a stack of lines, from the first
  wave in front to the last at the back, and the present one is bold. Drag up or down on the picture to move
  through it, or click the name above to choose another table by its picture. [Let one thing move another](#let-the-wavetable-move).
- **Organ** mixes nine drawbars. Raise the shorter stops for brightness.
  **Rotor depth** adds a rotating speaker. Under **Rotor speed**, **Off**
  means slow and **On** means fast. **Spin time** sets how long the change
  takes. Try **Soft reed** and **Spinning brass**.
- **Electric piano** responds to how hard you play. Raise **Hammer hardness** for
  a brighter strike or **Pickup colour** for more bite. **Tremolo depth** adds
  a pulse. Compare **Felt hammers** and **Bell attack**.
- **Strings** plays plucked strings, struck bars or an electric piano. Choose under **Model**.
  Drag a knob up or down, or turn the wheel over it. Hold Shift for fine changes, double-click to
  reset, and click the number to type one. Under **Ring**, drag the squares in the picture.
- **Granular** turns a recording into a cloud of short grains. It is silent until you choose
  an audio file on the left of the panel.

## Make a synth wide or let it move

The Synth, FM synth and Wavetable share some settings. In the Synth the first are on the page **Sound** and the rest on **Pitch and LFOs**.
The FM synth shows the ten most useful first, and **More** has the rest. In Wavetable they stand in sections.

- **Unison** plays up to seven copies of each note, a little out of tune with **Unison detune** (**Detune** in Wavetable) and
  from side to side with **Unison width**. With seven copies a note takes several times the work, so a slow computer plays
  fewer notes at once. A new number of copies or type of filter is heard from the next note on.
- **One voice** plays one note at a time. With **Glide**, a note that begins while another is held slides there without a new start.
- The pitch envelope starts a note higher or lower. A bass that begins 24 semitones up and falls in 0.05 s has a hard front. In
  Wavetable, connect an envelope to **Pitch**.
- **Sub** adds a sine one octave below. **Filter type** is low pass, band pass, high pass or notch. **Steep filter** cuts twice as hard.
- Two LFOs move the pitch, filter, level and pan, and the pulse width or the depth of the modulation. They run in Hz, or with **LFO sync** in beats of
  the song. In Wavetable, use its connections.

Try the presets **Sliding bass**, **Wide saw lead**, **Glass pad** and **Drifting pad**.

## Let the Wavetable move

Three envelopes and three LFOs can move almost every control of the Wavetable. They stand on the left of its panel.

- Drag **Env 2** or **LFO 1** onto a knob, a picture or a button to connect them. Or press it and choose from the list, which
  also has **Pitch** and **Pan**. There are six connections.
- Below is a line for each connection: what moves, what it moves, and how much. Click the first two to change them. Drag the
  bar up or down for the amount, or click the number to type it. At 0 the connection is free again.
- A blue square marks a control that is moved. Point at it, and the line at the bottom names what moves it.
- In the picture of a table, the dark lines are those that the connections can reach. The bold line shows the position that
  is set, with its automation. It does not follow single notes.
- Envelope 1 is also the level of each note. An LFO says below its knob how often it goes round.

## Play a recording

**Sampler** plays one recording at different pitches. Drag a file from
**Project audio** to the waveform or click **Choose file**. **Import audio**
adds a file to the project. **Previous files** and **More files** page through
a long list. Choose a recording to assign it.

- Set **Root** to the key that should play at the original pitch.
  Type a note such as `C4` or its MIDI number, `60`.
- Drag **Start** and **End** on the waveform. With **Loop** on, the sound
  repeats from the loop point. Move the loop handle to change what repeats.
  Loop edits take effect on the next note. With a handle selected, use the
  left and right arrows to move one frame, or **Shift** and an arrow for ten.
- **Filter and more** has a filter with its own envelope, an envelope for the pitch, and four settings for how notes play.
- **One voice** ends a note when the next one starts, as for a bass.
- **Glide** slides from one note to the next. With **One voice** on, only notes that overlap slide, and the
  recording runs on, as in an 808 bass.
- **One-shot** plays to the end however short the note is, without the loop. **Release** then fades the end.
- **Reverse** plays from the end to the start.
- Try **Natural** for a quick attack or **Slow swell** for a gradual start.

**Replace** lets you pick another recording. **Clear assignment** disconnects
it from the instrument. **Reveal file** finds it in the project list.
These actions leave the original recording intact. If the file is missing,
use **Replace** to choose an available one.

## Build a drum kit

**Drum machine** has 16 pads on MIDI keys 36 to 51. Choose a pad to edit it.
Pick **Kick**, **Snare**, **Hat**, **Clap**, **Tom** or **Cymbal** as the source
for a built-in sound. **Tight kit** has shorter hits than **Studio kit**.

Choose a pad and layer, then assign a recording as for the sampler.
This sets the source to **Sample**. A drop on another pad fills its first
layer. A drop on the current pad fills the selected layer. You can also
drop directly on a layer number.

Each pad can use up to eight layers. Fill every layer in use to avoid silent hits.
Normally harder hits choose higher layers. Turn on **Round robin** to cycle
through them instead. Give two pads the same nonzero **Choke group** to let
one hit cut off the other, as with a closed and open hi-hat.
**Cut previous** stops an earlier hit on the same pad.

## Give a drum its own track

To put an effect on one drum, choose its pad and press **Own track**. To do this for every
drum that is played, open the menu of the track and choose **Split all drums**. The song sounds as before:
the effects, volume and automation of the track are now on a group around the new tracks. Pads with the
same **Choke group** stay together on one track. Remove effects on notes, such as Scale, first.

## Load an SF2 or SFZ instrument

Drop an `.sf2` file or the folder of an `.sfz` instrument on Bloodline to play a recorded
piano, strings or a drum kit. See [SF2 and SFZ instruments](soundfonts.md).

## Use a VST3 instrument

Choose **VST3 instrument…** in the list of kinds to play notes through a plugin on
your Windows computer. See [VST3 plugins](plugins.md).

## Play a synth or drum machine on your desk

Choose **Hardware synth** in the list of kinds to play a device that is connected over MIDI. Your browser asks once
whether Bloodline may use MIDI; choose **Allow MIDI** in the panel if you said no before. Then:

1. Choose the device under **Choose an output** and its **Channel**.
2. Draw or record notes as for any other instrument. Clips, launcher clips, bends, modulation and
   the notes you play live all go to the device.
3. To pick a sound, set **Program** from 1 to 128. Some devices also need **Bank** (controller 0) and
   **Fine bank** (controller 32). At **None**, Bloodline sends nothing and the device keeps the sound you chose on it.

Up to eight knobs of the device can follow the song. Look up their numbers in its manual, for example 74 for
the cutoff, and set them under **MIDI number**. The slider above then moves the knob, and you can automate it: right-click it and
choose **Show automation lane**. **Name controllers…** gives them names.

The sound comes from the device, so it is late by the time it needs. Raise **Delay** until it is in time with the other
tracks; its notes are then sent that much earlier. If a note hangs, press **End all notes**.

To hear the device through Bloodline, connect it to an input of your audio interface, add an audio track, arm it for that
input and turn on [Hear yourself](recording.md).

An export, a freeze and a bounce cannot reach the device. Record it first: with the audio track armed, press record and let the song
play once, then mute the hardware track. The export window names the tracks that would be silent.

The song keeps the name of the output. On a computer without it, the panel says so and the rest of the song plays.
Bends reach as far as the device is set to, often two semitones. Settings of a hardware synth cannot move by themselves,
and keys you play live skip the effects on notes.

## Keep a sound you made

Click the name of the sound and choose **Save sound…**. Your sounds come first in the same
list, in every song. See [Save your own sounds](sound.md).
