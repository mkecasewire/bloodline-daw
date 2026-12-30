# The arrangement

[First song and guide index](README.md) · [Time and tempo](time.md) · [Shortcuts](shortcuts.md)

Time runs from left to right. Each row is a **track**. A **clip** plays part or all
of a recording or a list of notes. Several clips can use the same recording.
The clip launcher is not available in the editor yet. To hear clips together,
place them on separate tracks at the same bar.

## Find your place

The thin strip below the top buttons is a map of the song. Drag the box to move
around. Pull a side of the box to zoom. Double-click the map to see the whole song.

You can also drag the numbered ruler sideways to scroll, down to zoom in or up
to zoom out. Press **Z** to see the selection up close, or the loop if nothing
is selected. **Shift+Z** goes back to the previous view.

## Grab the right part

| Grab here | What happens |
| --- | --- |
| Name strip across the top of a clip | Click to select. Shift-click or Ctrl-click to add or remove a clip. Drag to move the selection. Ctrl-drag makes a copy. |
| Waveform or empty space | Click to place the start marker and clear the selection. Drag to select a stretch of time. Drag across rows to include more tracks. |
| Left or right edge, halfway down | Drag inward to trim. Pull back out to reveal more of the recording, up to its end. |
| Square just below the name strip | Pull the left one right to fade in. Pull the right one left to fade out. Zoom in if you can't see the handles. |

**Watch where you drop.** Moving or copying a clip over another on the same
track replaces the covered part. Use **Undo** if you lose a phrase. Put clips
on separate tracks to hear both at once.

Select a clip to see its details at the bottom. Close other panels or make the
window taller if needed. Click a value, type and press **Enter**. **Start** moves
the clip. **End** and **Length** trim the right edge. In 4/4, `3.1.1` means the
start of bar 3. A length of `2.0.0` means two whole bars. For audio, enter
**Gain** in decibels and **Fade in** or **Fade out** in seconds.

## Cut, copy and join

Right-click a clip or inside your selection. The menu changes with the selection.

- **Cut** takes the selection out. **Copy** leaves it in place. Right-click empty
  space on the destination track and choose **Paste**. The marker moves to the
  end of the copy, ready for another paste.
- **Delete** leaves a gap. Later music stays in time.
- **Split** cuts selected clips at the start marker. Click the ruler to set the
  marker inside a clip first. Both pieces stay selected. With a time selection,
  Split cuts at both ends of the range.
- **Join** puts two continuous pieces of the same file back together. They must
  touch on one track, have matching gain and have no fades where they meet.
- **Rename** changes the selected clip's name. **Select all clips** selects the
  whole arrangement. **Loop selection** [repeats a passage](time.md) during playback.
- **Edit notes** opens a [note clip](notes.md). **Export MIDI** saves the notes
  from the selected note clips.

## Make copies

**Duplicate** puts one copy straight after your selection. For more, choose
**Repeat…**. Type the number of **Extra copies** and press **Enter**. Or choose
**To the end of the song** or **To the end of the loop**. The last copy stops
at that point. The end of the song is the end of the last clip.

A group of clips repeats as a pattern, keeping the gaps. If the pattern is
within a hundredth of a beat of a whole number of beats, the copies start on
that whole-beat spacing. One **Undo** removes the copies and restores anything
they covered.

For one clip, hold **Alt+Shift** and drag its right edge. Pull back to remove
copies before you let go. The edge still snaps. Turn **Snap** off to finish
between grid lines.

## Move a section of the song

Drag across a waveform, then right-click inside the range. These three commands
affect **every track**, even if you only dragged across one. They also move loop
boundaries with the music.

- **Insert silence here** opens a gap at the start of the selection, as long as
  the selection.
- **Remove this time** cuts out the section and pulls later music back to close
  the gap.
- **Repeat this time** inserts a copy after the section and moves later music
  along to make room.

## Edit one audio clip

Right-click one audio clip. **Turn upside down…** flips the waveform above
and below its centre line on both channels. This changes polarity. To play
backwards, use **Edit audio…** and choose **Reverse**.

| Edit audio command | What changes |
| --- | --- |
| **Reverse** | Plays the selected clip from end to beginning. |
| **Normalise…** | Changes the whole clip's level. Use **Highest peak** for the loudest instant in dBFS or **Loudness** for the overall level in LUFS. Adjust the target with **−** and **+**. Loudness can fall short to keep peaks under −1 dB. |
| **Remove silence at the ends** | Trims quiet ends. The part you keep stays in time. Pauses in the middle stay too. |
| **Make mono** | Combines left and right into one channel. |
| **Swap left and right** | Exchanges the two sides of a stereo clip. |
| **Remove offset** | Centres the waveform around zero. It leaves the timing alone. |

For **Normalise…** and **Turn upside down…**, wait for **Ready to compare**.
Listen with **Before** and **After**. **Stop** ends the preview or stops a job
in progress. **Retry** starts a stopped job again. **Apply** keeps the result.
**Cancel** leaves the clip alone.

The other edits take effect straight away. **Remove silence at the ends** trims
the existing clip. The other commands under **Edit audio…** make a new recording
of just the part the clip plays. Other clips using the original recording stay
as they were. Use **Undo** to go back.

## Work with tracks

Right-click empty space for **Add audio track** or **Add instrument track**.
The second gives you a synth. **New note clip** starts a [part to edit](notes.md).

Drag a track name on the right to reorder the rows. Drag the bottom edge of
a track header to change its height. The triangle before the name folds the
row. Alt-click it to fold or open all the rows. Double-click the name for effects.

Right-click a track name or open its small menu.

- Choose a colour, **Rename**, **Duplicate** or **Delete**. Here the command
  affects the track and its clips. **Instrument** opens the sound controls
  for an ordinary track. **New note clip** opens an empty clip for writing notes.
- **Group** puts the track in a new group. **Ungroup** keeps the members.
  With a return track present, **Send to…** routes a copy of the sound to it.
  See [Mixing](mixing.md).
- **Send as a file…** prepares [tracks to share](sharing.md). **Export MIDI**
  saves the track's notes when it has note clips.
