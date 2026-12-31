# Sound problems

[First song and guide index](README.md) · [Mixing](mixing.md) · [Recording](recording.md)

## Nothing plays

Bloodline looks for the reason and says it. The line goes away by itself as soon as the sound runs.

At the top of the page, about the computer and the browser:

| What it says | Good to know |
| --- | --- |
| The browser holds the sound back until you click. Click the page. | Browsers want one click or key press on a page before it makes a sound. |
| This computer has no sound output. Plug in headphones or speakers, and the sound starts by itself. | It takes a few seconds. After half a minute without sound the song has stopped: press **Play** again. |
| The sound does not start. Another program may be using the sound device. Close that program, then press Play again. | Some music programs keep the device for themselves. |
| The sound stands still, and Bloodline is trying to start it again. If it stays silent, close other programs that use the sound device. | The sound ran before. After a short break the song goes on by itself. |

If the output that you chose is gone, a line begins with its name: “… is not available, so the sound goes to this
computer's default output. It goes back when the device returns.” Until then you can choose another one, as below.

At the bottom left, about the song, when you press **Play**:

- The song is empty. Add a clip to hear something.
- Nothing plays after this place. Click the ruler above a clip, then press Play.
- The loop has no clips in it. Move it over a clip, or press Ctrl+L to turn it off.
- The tracks that play from here are on the silent side of the crossfader. Move it in the mixer to hear them.
- The tracks that play from here are muted. Click a highlighted M to hear one.
- The clips that play from here are muted. Select them and press Alt+M to hear them.
- Only soloed tracks are heard, and none of them plays from here. Click Clear solo above the tracks.
- The Main slider is at Off. Raise it to hear the song.

If you export and it says "All clips are muted, so there is nothing to export. Select them and press Alt+M to hear them.", do that
and export again.

If none of these shows, look at the meters.

**Sound off** at the bottom right can be normal when you first open the page.
Click the numbered ruler above a clip, then click the **Play** triangle. Look
for **Sound on** and a moving red line. This playhead can carry on past the last
clip in silence.

While the line crosses a clip, check the pairs of vertical meters on the right.

| What you see | What to try |
| --- | --- |
| The **Main** meters move but you hear nothing | Check the tab's mute setting, your device volume and the output below. |
| Track meters move but **Main** stays dark | Raise the **Main** slider from **Off**. Check the level of any group the track plays through. |
| A track says **Muted** | Click its highlighted **M**. Soloing a muted track leaves it muted. |
| A track says **Silent** | Click **Clear solo** above the tracks. Check the **M** button on the group too. |
| Just one clip is quiet | Click its name strip. If **Gain** reads **Off**, enter `0` and press **Enter**. |
| A note clip is quiet | Check the track's [instrument](instruments.md). For drums, use notes from C2 to D♯3. |

## When the sound breaks up

If you see red marks on the **Main** meters, turn down **Main** and replay the
passage. If a click always occurs at a cut, try a short [fade](arrangement.md)
on that edge. For a click in the middle of a recording, see [Repair a click by drawing](repair.md). If the problem is in a new take, check the [input level](recording.md)
and keep the page in view while recording.

If it breaks up in many places, the computer may have too much to do.
Press **Play**, then choose **Finish and share** › [What is heavy?](app) in the project menu.
You can also click the message about fewer voices or effects being turned off.

- **Engine** shows how much of the last second went into making sound. At 100% the engine used all the time it had.
- **Gaps** counts the times the browser ran out of sound since Play, if the browser reports them. The last three
  times are in seconds of the song, near where the panel noticed a change. Several gaps can arrive in one report.
  Gaps while the panel was closed count too, but their times are unknown.
- **Effects** compares built-in effects on your computer. A background worker runs the same test sound through each
  effect with your settings. The panel shows the total time for a block of 128 frames and each effect’s share of that
  time. **Tracks** adds the shares for each track. A group shows only its own effects.
- You see **estimated shares** until the comparison finishes, or if the browser cannot run it. The live **Engine** reading
  includes other work too. The comparison leaves out frozen tracks, instruments, plugins and effects on notes. What
  each effect costs during the song can change with the sound, sidechains, automation and automatic overload protection.

**Freeze** plays a recording of the track. **Turn off** keeps the effect settings. For a Clipper at 8x, **Use 4x**
asks for less oversampling. These changes also affect the export. **Undo** reverses the last change to the song.

## When a sudden loud noise is faded out

A delay that feeds itself, a filter turned to its end or a broken plugin can suddenly get far louder than the song. If the
sound for your speakers stays over +12 dB for more than a hundredth of a second, Bloodline fades it out. A line at the top
names the loudest track, or Main if only the sum is too loud. Turn that track down or look at its effects, then click
**Go on** in the line. If it is still too loud, the sound goes away again.

The song keeps running meanwhile, so the meters still move. Recordings and exports are never faded out this way.
The same guards what you hear before you choose it, from the lists of sounds, files and templates. There the next one you play is heard again.
To let everything through, open **Preferences**, choose **Audio** and click **Loud noise fades out**.

## Choose where sound goes

![The gear to the right of the question mark opens Preferences.](sound.png)

Click the gear at the top right, or choose **Preferences** in the project menu.
Under **Audio**, choose a device or **The computer's default output**.

If you see **Show my devices**, click it and allow the browser to use the microphone
to list devices. Bloodline releases that microphone access straight away. If the
browser can't switch outputs, use your computer's sound settings instead.

Not every browser lets a page choose the output. Preferences says so then, and the sound goes to the device
chosen in your computer's sound settings.

## A recording is missing

A waveform can still be visible when the recording is missing. If you have a
[project copy](storage.md) with the audio, save your current work before opening it.
Otherwise, [import](files.md) the original recording again and rebuild the affected
clips. Check the result before exporting.
