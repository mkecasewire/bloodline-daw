# Record a microphone or line input

[First song and guide index](README.md) · [Time and tempo](time.md) · [Sound problems](sound.md)

Use headphones so the microphone does not pick up the backing tracks.
Record on a fresh track if you want to hear the old part while you play.

## Choose the input

1. Click **Audio track** under the tracks on the right, or use an existing track.
   Click **R** on the track to arm it. Allow microphone access when the browser asks.
2. Click the input name at the bottom left to choose a device. If you see only
   **The browser's input**, select it to open the default input. For one microphone
   or guitar choose **Input 1** or **Input 2** to match the socket. **Stereo** uses
   both channels. A device the browser reports as mono still records in mono.
3. Play the loudest part and watch **Input peak**. If it turns red, turn down the
   input on your device. The track volume changes playback.

Only one track can be armed. Groups and returns have no **R** button. If the input
won't open, check the browser's microphone permission, close other apps using the
device and click **Try again**. If the device has only one channel, choose **Input 1**.

## Make a take

1. Click the numbered ruler where the take should start. Check the position after
   **Ready to record at**. Choose a **Count-in** of **1 bar** or **2 bars**.
2. Click **Start recording** or the round **Record** button at the top. Listen for
   the count, even if the metronome is off. Press **Esc** during the count to cancel.
3. Play when the count ends. Keep this tab in view. Press **Space** or click
   **Stop recording** to finish. Wait for the new clip to appear.
4. Click **R** again with the panel open to release the input. **Close panel** only
   hides the controls. Click the armed track's **R** to show them again.

During a take the song plays straight through the loop. Existing clips on the armed
track stay quiet. The new clip replaces the part it covers. **Undo** restores the
previous arrangement in one step. For a second take alongside the first, arm another track.

If Bloodline reports gaps, listen back at the times in the warning. Close other
busy tabs or apps and record another take if sound is missing.

Recording captures audio from the selected input. Playing a [keyboard instrument](playing.md)
does not write a MIDI take. To enter those notes, use the [note editor](notes.md).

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
