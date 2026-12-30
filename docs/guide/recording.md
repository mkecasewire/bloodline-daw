# Record notes and sound

[First song and guide index](README.md) · [Play an instrument](playing.md) · [Time and tempo](time.md) · [Sound problems](sound.md)

Play over your song and keep what you played: sound from a microphone or line input on an
audio track, notes on an instrument track, or both at once.

## Choose a microphone or line input

1. Click **Audio track** under the tracks on the right, or use an existing track.
   Click **R** on the track to arm it. Allow microphone access when the browser asks.
2. Click the input name at the bottom left to choose a device. If you see only
   **The browser's input**, select it to open the default input. For one microphone
   or guitar choose **Input 1** or **Input 2** to match the socket. **Stereo** uses
   both channels. A device the browser reports as mono still records in mono.
3. Play the loudest part and watch **Input peak**. If it turns red, turn down the
   input on your device. The track volume changes playback.

You can arm one audio track and one instrument track. Groups and returns have no **R** button. If the input
won't open, check the browser's microphone permission, close other apps using the
device and click **Try again**. If the device has only one channel, choose **Input 1**.

## Record sound

1. Click the numbered ruler where the take should start. Check the position after
   **Ready to record at**. Choose a **Count-in** of **1 bar** or **2 bars**.
2. Click **Start recording** or the round **Record** button at the top. Listen for
   the count, even if the metronome is off. Press **Esc** during the count to cancel.
3. Play when the count ends. Keep this tab in view. Press **Space** or click
   **Stop recording** to finish. Wait for the new clip to appear.
4. Click **R** again with the panel open to release the input. **Close panel** only
   hides the controls. Click the armed track's **R** to show them again.

With the loop off, or the start marker behind it, the song plays straight on. Existing clips
on the armed track stay quiet. The new clip replaces the part it covers. **Undo** restores the
previous arrangement in one step. For a second take alongside the first, arm another track.

If Bloodline reports gaps, listen back at the times in the warning. Close other
busy tabs or apps and record another take if sound is missing.

If the browser crashes or the page is reloaded while you record sound, the recording comes
back on a new track when you open Bloodline again. The last few seconds can be missing.

## Record several takes

1. Set the **loop** around the part and turn it on.
2. Press **Record**. The recording starts where the loop starts, and goes round until you stop it. If the start marker
   is behind the loop, it starts there and does not go round.
3. You get one clip as long as the loop. It plays the last take that you finished.

To hear another take, right-click the clip and choose **Play take 2 of 5**, or close the
Recording panel, select the clip and press **−** and **+** beside the take at the bottom left.

## Build one good take

Pick the best part of each take and let them play as one.

1. Select the clip and click **Take 5 of 5** at the bottom left, or right-click it and choose **Show takes**.
   Each take gets a lane below the track. What plays is bright, the rest is pale.
2. Drag over a part of a lane. This take now plays there. Bloodline cuts the clip and adds a short crossfade, so
   that you hear no click.
3. Drag the edge between two parts to move it. Hold **Alt** to ignore the grid.
4. Click a part to select it and press **Up** or **Down** to go through its takes. Double-click a lane to play its
   take in the whole part.

**Listen** beside a lane plays that take from start to end, in time with the song. Click it again, or stop the song, to
go back to your choice. It changes nothing in your song and is never part of an export.

Neighbouring parts with the same take become one again when you next drag over the lanes. **Undo** takes back one drag at a time.
A note that crosses an edge ends there, and a note that began before the part is not played.

When you are happy, right-click the clip and choose **Keep only what plays**. The lanes go and the parts stay as ordinary
clips. The recording stays in the project, so you can still pull out their edges.

## Hear yourself while you play

Click **Hear yourself** in the Recording panel to hear the input through the effects, level and pan of the armed track.

- **Use headphones.** Through speakers, a microphone hears itself and howls. That is why this is off until you
  switch it on, and off again whenever an input is opened. If your audio interface already plays the input to you,
  turn that off or leave this off, or you hear yourself twice.
- The recording stays without effects, so you can change them later.
- The panel shows how late you hear yourself. It is the browser's estimate until you use **Measure delay**.
- A limiter or saturator anywhere in the song adds a little to it. The panel names them, and **Leave out** plays the song
  without them while you hear yourself. Without its limiter, the song can be louder and distort. Exports always have them.
- You hear nothing while the track is muted or another one is soloed.

## Record what you play

1. Press **R** on a track with an instrument. The Recording panel opens at the bottom.
2. Click **Play with the computer keys**, or use your [MIDI keyboard](playing.md).
3. Click the ruler where the part should start, then press the **Record** button at the top.
4. After the count-in, play. The notes appear on the track. Press **Record** or **Space** to stop.

You get a note clip that you can [edit](notes.md). It ends on a bar line, or where the next clip begins.
It replaces what the track had there. One undo takes the whole recording back.

- Notes land where you heard them, so a slow sound output does not make them late.
- A note played just before the start belongs to the first beat. Keys you still hold end with the recording.
- Turn on **On the grid** before you record to move the start of each note to the nearest grid line.

The sustain pedal and the pitch and modulation wheels are recorded too. While the computer keys play notes, use the buttons
instead of shortcuts; **Esc** gives the shortcuts back.

## Both at once

Arm one instrument track and one audio track. **Record** then writes a clip on each of them, and one undo
takes back both.

## If the recording lands late

Stop playback and leave the input open. Click **Measure delay** with the microphone
near a speaker so it can hear the short test sound. Bloodline uses the measured delay
to move future recordings earlier. It remembers the measurement for that input in this
browser. If it cannot hear the test, try again in a quiet room. Without a measurement
Bloodline uses the browser's estimate.

## Tune before recording

Choose **Tuner** from the project menu and allow microphone access. Play one
steady note. **Chromatic** finds the nearest note. Pick Guitar, Bass, Ukulele,
Violin or Drop D to see the nearest open string instead. If the display says
**Flat**, tune up. For **Sharp**, tune down. Aim for **In tune**.

Leave **A4 (Hz)** at 440 unless you need another reference. You can set it
between 400 and 480. The browser remembers the tuning and reference.
**Close** releases the tuner's microphone. Tuning does not record a clip.
