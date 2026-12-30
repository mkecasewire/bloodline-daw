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
click the kind. If you had already changed its sound, confirm the replacement.
**Remove instrument** leaves the notes and effects in place.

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

## Let a level or pan move by itself

Right-click a volume, a pan, a send or the volume of **Main** and choose **Move by itself**. A pan
with **Sine** drifts from side to side. A volume with **Steps** and a length of 1 bar becomes a
rhythm. The blue band shows how far it goes and the red mark where it is now. You can still drag
the control to move the middle, and **M** and **S** work as before. A volume also swings upwards,
so check the main meter. With **Follow track** and an amount with a minus, music steps back whenever
the voice sings, without a compressor. [More about movement](automation.md)

## Freeze a track

A long chain of effects makes the computer work hard. Open the track menu and choose
**Freeze** to play finished audio instead. Volume, pan, **M**, **S** and sends still work.
The clips, the instrument and the effects are locked until you choose **Unfreeze**, which
brings all of them back. A group menu has **Freeze its tracks**.

After a tempo change a frozen track plays its clips and effects again and stays locked.
Choose **Freeze again**, or go back to the old tempo. The same goes for a bass that ducks
under the kick: once you change the kick, the frozen bass plays live until you freeze it again.

**Flatten to audio** in the menu of a frozen track replaces its clips and effects with the
audio for good. To do this with some clips only, select them, open the clip menu and choose
**Bounce in place**. **Undo** takes back each of these.

## Fix one loud clip

Click the clip’s name strip. In the bottom panel click **Gain**, type `-6` and press
**Enter** to cut just that clip by 6 dB. Type `0` to restore the original level.
Make the window taller if the panel is missing.

## Bring a sung line in tune

Right-click a clip with one voice and choose **Correct pitch…**. Grey bars show the notes as sung,
blue bars where they go. Press **Before** and **After** to compare, then **Apply**. **Undo** brings the
old sound back.

- **Scale** starts with all notes, so each goes to the nearest one. If you know the key, choose
  it, and notes outside it are corrected too.
- Lower **Strength** and a slower **Speed** sound more natural. **Instant** is the robot effect.
- Click a bar and press **↑** or **↓** to move that note. **Leave alone** keeps it as sung.

Chords, drums and several voices at once cannot be corrected. Bloodline says so and leaves the clip alone.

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

## Let the kick duck the bass

There are two ways to turn a part down whenever the kick hits, so that both stay clear.

- **Follow the kick.** Open the **Effects** panel of the bass, add a **Compressor** and choose the kick’s track
  under **Follows**. Lower **Threshold** until the bass dips with every kick, and set how fast it comes back with
  **Release**. This works for a voice over music too: put the compressor on the music and follow the voice.
  The kick still ducks the bass while it is muted. If the drums are one recording, lower **Key high cut** to about
  120 Hz so that only the kick counts. **Listen to key** plays what the compressor follows. Turn it off afterwards.
- **Duck to the beat.** Add this effect to turn a track down on every beat of the song, without a kick track. **Depth**
  is how far down it goes. **Hold** and **Recover** shape the way back, and **Every** changes how often it ducks.

A track that gets sound from the bass, such as a group the bass is in, is not in the list, because the sound would go
round in a circle.

## Make a synth speak

A **Vocoder** gives a synth or any other sound the shape of a voice, so that the synth seems to talk or sing.

1. Put the voice on one track and a synth that holds long chords on another. Bright sounds with many notes work best.
2. Open the **Effects** panel of the synth, add **Vocoder** and choose the voice’s track under **Voice**.
   Until you do, the synth plays unchanged.
3. Mute the voice’s track if you want to hear only the synth. A muted voice still shapes it, and so does one with its
   fader down.
4. Pick a starting point with **Choose sound**. More **Bands** make the words clearer, and **Sibilance** brings out
   s, f and t. **Shift** makes the voice sound smaller or larger.

No synth yet? Turn on **Built-in synth**, or choose **Bright wire**, **Long vowels** or **Small robot**. The effect then
plays a chord of its own on **Root** and **Chord**, even on an empty track. **Hold** keeps the present vowel until you
turn it off. Turn it on while the voice sounds: it starts every playback empty.

## Play through an amp

Open **FX**, click **+ Add** and pick **Amp**. Click **Choose sound** above the controls.
Try **Clear chords** for a clean guitar or **Growling bass** for a driven bass.
Raise **Gain** for more distortion and trim **Output** to compare at the same volume.
**Character** changes the amplifier. **Cabinet** changes the speaker sound. Pick **Off**
to use another speaker effect later in the chain. If you hear hiss between notes,
turn on **Gate** and raise **Gate level** until the hiss stops. Check that quiet notes
still ring out.

## Control the bass without turning down the whole mix

Choose **+ Add** and **Multiband compressor**. Start with **Mix gentle** under
**Choose sound**. Each column controls one band, from low on the left to high on the
right. With **Mix** at 100%, turn on **Solo** in band 1 and adjust **Low border** to
hear which notes it covers. Turn **Solo** off, then lower the band's **Threshold**
until the loud bass notes sit in the mix. A **Ratio** of 1 leaves the level alone.

**Bands** switches between two, three and four bands. The hidden bands keep their
settings. **Upwards** brings up quieter sounds in a band and **Max lift** limits that
boost. **Undo** restores all the settings from before a sound change.

## Two keyboard sounds

**Organ** combines nine drawbars. Start with the 8-foot drawbar and raise the shorter
stops for brightness. **Rotor depth** blends in the rotating speaker. **Spin time**
controls the transition between slow and fast. Try **Soft reed** for a quiet part or
**Spinning brass** for a stronger one.

**Electric piano** responds to how hard a note is played. Raise **Hammer hardness**
for a brighter strike or **Pickup colour** for more bite. **Tremolo depth** adds
a pulse. **Felt hammers** and **Bell attack** give two different starting points.
