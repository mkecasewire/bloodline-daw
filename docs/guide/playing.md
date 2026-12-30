# Play an instrument

[First song and guide index](README.md) · [Writing notes](notes.md) · [Shortcuts](shortcuts.md)

Play the instrument of a track with the keys of your computer or a MIDI keyboard. You hear it
with the sound, effects and volume of that track, while the song plays or stands still.

## With the computer keys

1. Click the **piano button** at the top right, or choose **Play an instrument** in the project menu.
2. Select a track with an instrument. In an empty song, click **Add a synth**. If the track has
   no instrument yet, click **Choose one**.
3. Play. The middle row from **A** is the white keys, and the row above has the black ones.
   **Z** and **X** change the octave, **C** and **V** how loud the notes are.

Those keys are not shortcuts now. Press **Esc** or click the piano button again to get the
shortcuts back. Many computer keyboards can't tell more than a few keys held together.

## With a MIDI keyboard

1. Connect the keyboard, click the piano button and choose **Use a MIDI keyboard**.
2. Allow MIDI when the browser asks. The panel then shows the name of the keyboard.

From then on it plays the selected track, also with the panel closed. The sustain pedal works.
Use Chrome, Edge or Firefox for MIDI. Safari does not support it.

## Bend a note or add vibrato

Hold a note or a chord. Move the pitch wheel up or down to bend the live notes by up to two
semitones. Return it to the centre to play in tune. Raise the modulation wheel for vibrato.
At the top it moves the pitch half a semitone either way, five times a second.

Both wheels affect the notes you play on the selected track, including the computer keys.
Notes that are already in the song keep their own bends. If you play the same key as a written note, the most recent
attack takes over until one lets go. On drums, the wheel changes the sound of the hit on
that pad. It does not select another pad.

Switching tracks or leaving the window resets both wheels. Unplugging a keyboard resets
the wheels it controls. When you record, both wheels
are kept with the notes. A clip that has them shows two thin curves over its notes: bend around
the middle, vibrato from the bottom up. To take them out, right-click the clip and choose
**Remove bends and modulation**. They can't be drawn or changed by hand yet.

The sustain pedal needs no curve: a recorded note is as long as you heard it.

## Choosing an instrument

Bloodline includes **Strings** (plucked strings, struck bars and electric piano, chosen with **Model**)
and **Granular** (turns a recording into a cloud of grains). **Granular** needs an audio file on the
left side of the **Instrument** tab and stays silent until one is assigned.

## Play a VST3 instrument

Select a track with a VST3 instrument and play. The Bloodline Companion app must be running and connected. The
sound comes about 15 to 20 ms later than that of a built-in instrument, and the first note a little later still. Each VST3
effect on the track adds a little more.

- Effects on the track work as usual, VST3 effects too. VST3 effects on a group, a return or the main track are
  left out while you play, and come back when you start the song again.
- The pitch and modulation wheels don't reach VST3 instruments yet. The sustain pedal works.

## If you hear nothing

- Look at the panel. It says when the track is muted, has no instrument, or is a **Sampler** or
  **Granular** track without a recording yet.
- If another track has **S** on, only that one is heard.
- For a VST3 instrument, check that the Bloodline Companion app is open.

If the sound comes late, use speakers or headphones with a cable: Bluetooth adds a delay
that Bloodline can't remove.

## When a device goes away

Unplugged headphones, a Bluetooth break or a closed laptop do not harm the song. A line at the
top of the page says what happened and goes away when all is well again.

- After a short break the song goes on by itself. After half a minute or more, or when the
  computer slept, it stops where it was. **Shift+Space** goes on from there.
- A recording ends when its microphone or the sound is gone. Everything up to then is kept. The
  microphone opens again when you plug it in.
- Notes held on a MIDI keyboard end when it is unplugged. Plug it in again and play on.
- When the Bloodline Companion app stops, tracks with plugins play what is ready. Start the app
  again and Bloodline finds it by itself.

If there is still no sound, click the page once and check the output in the preferences.

To keep what you play, see [Record notes and sound](recording.md).
