# Mixing

[First song and guide index](README.md) · [Sound problems](sound.md) · [Export](export.md)

[Loop](time.md) a section where the parts play together. Start by turning down whichever
part makes the others hard to hear.

## Choose a sound for notes

Open the track menu and choose **Instrument**. You can also open **FX** and select the
**Instrument** tab. Pick **Synth**, **Sampler**, **Drum machine**, **FM synth** or
**Wavetable**. The instrument plays the track’s notes. Its sound and any recorded
audio on that track pass through the same effects. Groups and returns mix other tracks.

Click the sound name to pick a preset or use **Previous** and **Next**. Drag a slider
or double-click a value to type it. **Earlier** and **More** show other settings.
From the keyboard use **Tab** to reach a control, **Enter** to choose or type, and
the arrow keys to adjust it. **Undo** takes back a whole drag or preset change.

- **Synth** has separate envelopes for the filter and the loudness. Pulse width
  changes the tone only when at least one oscillator uses a pulse wave.
- **Sampler** plays a recording pitched from its **Root** key. Type a name such as
  `C4` or a MIDI number such as `60`. Drag **Start** and **End** on the waveform.
  Turn **Loop** on to repeat from the loop point. Arrow keys on a handle move it one
  frame at a time. Hold **Shift** for ten. Changes take effect on the next note.
- **Drum machine** plays pads 1 to 16 on MIDI keys 36 to 51. Choose a pad and a layer
  before choosing a recording. Drop a file on a layer or on the selected pad to fill
  that layer. A drop on a different pad fills its first layer.

Drag a file from **Project audio** onto the sampler or a pad. You can also use
**Choose file** or **Replace**. **Reveal file** finds it in the list. The original
recording stays intact. If a file is missing, replace it with an available recording.

Click **On** to silence the instrument and keep its settings. To change instruments,
click the kind and confirm the replacement. **Remove instrument** leaves the notes
and effects in place.

## Balance the tracks

Under each track name on the right, drag the long **volume** slider left to turn the
track down or right to turn it up. The number shows the change in decibels (dB).
At **0.0 dB** the level stays the same. All the way left is **Off**.

The short slider controls **pan**, the position of the sound between the speakers.
**C** is centre, **50L** is all the way left and **50R** is all the way right.
Double-click a slider to return to 0 dB or centre.

- **M** mutes a track. Click it again to bring the track back.
- **S** solos a track. Turn on **S** for the bass and drums to hear just those two.
  **Clear solo** above the tracks brings back the rest, leaving muted tracks muted.

## Fix one loud clip

Click the clip’s name strip. In the bottom panel click **Gain**, type `-6` and press
**Enter** to cut just that clip by 6 dB. Type `0` to restore the original level.
Make the window taller if the panel is missing.

## Check the whole mix

**Main** at the bottom right sets the level of the combined tracks. The two vertical
meters beside it show the left and right channels. A red line marks a peak over the
limit. Play the loudest passage and lower **Main** until the red lines disappear.

## Shape a track with Glitch or Dynamic EQ

Open the track’s **Effects** panel and click **+ Add**. Both effects start with the sound unchanged.

- **Glitch** follows the song tempo. Choose **Gate** to play a rhythm with the volume.
  The default pattern, `21845`, opens every other sixteenth. A pattern is a number from
  0 to 65535. The first step adds 1, the second adds 2, the third adds 4 and so on.
  For a pulse on each quarter note, try `4369`. Raise **Swing** to delay the offbeats.
- For a repeating slice, let some audio play in **Bypass**, choose a **Division** and
  switch to **Repeat**. **Reverse** captures a beat. A seek, loop wrap or stop clears
  the captured sound. **Tape** slows to a halt with **Stop** on and starts up with it off.
  The two sweeps move the cutoff between the chosen frequencies and back over the sweep period.
- **Dynamic EQ** changes the tone when a band crosses its threshold. For a boomy voice,
  turn on band 1, choose **Bell** and try 145 Hz. Lower **Threshold** until the louder
  syllables lose some bass. A gain limit of `-6` caps the cut at 6 dB. A positive limit
  boosts the band instead, so leave room on the main meter. **Attack** sets how quickly
  the change arrives and **Release** sets how long it takes to fade away.

## Put a track in a room

Open **Effects**, click **+ Add** and choose **Room**. Set **Response** to **Paper Baffle**
for a filtered sound, **Wide Slaps** for spaced echoes or **Velvet Tail** for a longer stereo decay.
Start with **Dry** at 100% and **Wet** near 15% to hear the room behind the original sound.
On a return, leave Dry at zero and Wet at 100%.

**Choose recording** picks a file from the project and switches Response to **Recording**.
Use a recording of a short, sharp sound and its echoes, up to ten seconds long.
The name stays in the panel. Without the recording, the original sound passes through.

**Pre-delay** sets the gap before the first reflection. Shorten **Length** and raise **Fade-out**
to soften the end. **Low cut** and **High cut** filter the echoes. Zero turns a cut off.
**Match level** adjusts for the energy in the recording. Check the meter after a change.

While you play, the old room continues until the next one is ready. Longer recordings take
more time. If you see a warning about several rooms, try putting one on a return and sending
the tracks to it.

## Two keyboard sounds

**Organ** combines nine drawbars. Start with the 8-foot drawbar and raise the shorter
stops for brightness. **Rotor depth** blends in the rotating speaker. **Spin time**
controls the transition between slow and fast. Try **Soft reed** for a quiet part or
**Spinning brass** for a stronger one.

**Electric piano** responds to how hard a note is played. Raise **Hammer hardness**
for a brighter strike or **Pickup colour** for more bite. **Tremolo depth** adds
a pulse. **Felt hammers** and **Bell attack** give two different starting points.
