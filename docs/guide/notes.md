# Writing notes

[First song and guide index](README.md) · [The arrangement](arrangement.md) · [Shortcuts](shortcuts.md)

A **note clip** holds notes instead of a recording. The instrument of its track plays them.

## Add an instrument track

1. Below the tracks on the right, choose **Instrument track**, or press **Alt+Shift+T**. The track
   starts with a synth, and its sounds open at the bottom.
2. Pick another sound or another kind of instrument there. The small keys beside **FX** on the
   track open this panel again.
3. **Double-click** an empty place on the track to write notes. The new clip is one bar long.

## Make a note clip

On an instrument track, double-click an empty place. On any track:

1. Right-click an empty place on a track and choose **New note clip**. The clip starts there and
   lasts one bar. For another length, drag across the time you want first, then right-click it.
2. The notes open below the tracks with **Draw** switched on. Click to add a note, or drag to
   draw a longer one. Higher notes are further up, and later notes further right.
3. Press **Space** to listen. You can keep drawing while the song plays.

A track without an instrument gets a synth with a plain sound. Below the last track, **New note
clip** makes a new track too. A clip over selected time replaces what was there on that track.

## Turn a recording into notes

1. Trim the recording to the part you want. Right-click that audio clip and choose
   **Turn into notes…**.
2. Keep **On the grid** off to preserve the timing. Turn it on to move the starts
   of notes to the arrangement grid. If the grid is off, this uses sixteenth notes.
3. Choose **Melody** for a single voice or instrument, or **Drums** for a beat.
   Click **Stop** to cancel while Bloodline listens.

The new track appears just below the recording, with a Synth or Drum machine. Its
note clip covers the same time as the audio and opens for editing. **Undo** removes
the new track and notes together. The recording stays in place.

A clear tune with one note at a time works best. Several notes sounding together
can confuse the pitch detector. If nothing is found, try a clearer section with
less background sound.

## Change notes

| To do this | Do that |
| --- | --- |
| Move a note | Drag it. Up and down changes the pitch. |
| Make it longer or shorter | Drag its right end. |
| Copy it | Hold **Ctrl** and drag it, or see Copy and paste below. |
| Make it louder or softer | Drag its column in the **Velocity** strip up or down. |
| Make several louder bit by bit | Drag across the **Velocity** strip, starting beside a column. The columns follow the line. |
| Remove it | Click it with **Select** on and press **Delete**. |
| Select several | Choose **Select** and drag a box around them, or **Shift+click** each one. |
| Type exact values | Select a note and click **Pitch**, **Start**, **Length** or **Velocity** on the left. |

Notes snap to the grid shown beside **Draw**. Hold **Alt** to ignore it. **Quantise** pulls
notes that are off the grid towards it, and shows the result before you choose **Apply**.
Switch on **Scale** to keep new notes in the key you choose.

You hear a note while you draw, hold or drag it. Switch off **Hear** to write in silence. The
piano keys on the left always play, and you can slide along them.

With **Draw** on, dragging across the **Velocity** strip draws the columns by hand. If two or more notes are
selected, only those change.

## Arpeggiate, strum and vary

1. Select notes, or none for all notes of the clip, and choose **Change notes…**.
2. Pick a change. On the left are the plain ones, such as **Octave up**, **Twice as slow**, **Reverse**
   and **Strum**. On the right are effects such as **Arpeggiator**, **Chord** and **Note echo**.
3. The new notes show at once. Press **Space** to hear them with the song.
4. Drag the settings on the left, or press the arrow keys on them. Double-click one to reset it.
5. Choose **Apply** or press **Enter** to keep the notes, or **Cancel** or **Esc** to bring back the
   old ones. **Undo** takes back an applied change in one step.

Notes that would lie outside the clip or the keyboard are left out, and the panel says how many.
**Vary a little** uses the same chances for the same **Seed**; change it for another version.

## Reach what is out of view

Drag past the edge of the grid to reach what is out of view: the grid scrolls along.

## Bend notes and add vibrato

1. Click **Velocity** at the left of the strip under the notes. Choose **Pitch bend** or **Modulation**.
2. Click to add points and drag them. The middle of **Pitch bend** is in tune, the top is two semitones
   up and the bottom two down. More **Modulation** means more vibrato.
3. To correct a bend that went too far, drag its point back, or select it and type a value at the lower left.
   **Delete** removes the selected points.

Press **D** to draw freely and **V** to go back to points. **Shift+drag** selects time, and **Alt** ignores the
grid. What you recorded with the wheels of a keyboard shows here too. The curves stay with the clip when you
move, cut or copy it, and clips in the launcher play theirs as well.

Instruments that run in the VST companion do not follow these curves yet.

## Copy and paste

1. Select the notes and press **Ctrl+C**, or **Ctrl+X** to cut them.
2. To paste into another note clip, click the name strip of that clip above.
3. Click the ruler over the notes where the first one should go, then press **Ctrl+V**.

While the song plays, notes arrive at the playhead instead. If the dashed start marker is not in
view, they arrive at the left of the grid. Notes that would start after the end of the clip are left
out.

## See the other parts

**Other parts** shows the notes of the other tracks behind yours, in the colours of their tracks. Use
it to write a bass line against the chords. You cannot select or change them by accident.

- The arrow beside it lists the tracks with notes at this time. Click a coloured box to show or hide
  that track, or click a name to go over to its notes.
- If the other parts are higher or lower than what you see, scroll up or down.

## See several clips at once

**Shift+click** the name strips of several note clips. The notes of one can be changed; those of the
others are pale. Choose the clip to change under **Clips in view**.

Clips of the same track stand in a row. Click in any of them to change its notes: there is no need
to choose it first.

**+ New note clip** adds a clip on the same track, at the start marker.

## Make it taller

Drag the strip with **Notes** and **Close** up or down. Double-click a free place on it to make the
note editor as tall as it gets, and again for the normal height. The browser remembers it.

## Close and open it again

Press **Esc** or choose **Close**. To open the notes again, double-click the clip, or select it
and press **Enter**. **Undo** takes back one change at a time.

Each clip has its own notes: changing a copy leaves the original alone.

## Save notes as sheet music

Bloodline can save notes as a `.musicxml` file (MusicXML 4.0) that notation programs such as MuseScore,
Dorico, Finale or Sibelius can open.

- Click the project name at the top left and choose **Export sheet music** to save the whole song, with each
  track that has notes as a part.
- Open a track's menu and choose **Export sheet music** to save that track on its own.
- Select one or more note clips, right-click them and choose **Export sheet music** to save just those clips.

The file carries the name of the song, its tempo and time signature, and writes drum tracks on a percussion
staff. After saving, the status bar tells you which key signature was chosen and whether any timing or
voices were simplified. If there are no notes to export, the status bar says so and no file is saved.
