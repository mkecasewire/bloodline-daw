# The arrangement

[First song and guide index](README.md) · [Time and tempo](time.md) · [Shortcuts](shortcuts.md)

Time runs from left to right. Each row is a **track**. A **clip** plays part or all of a file
on that track. You can use the same file in several clips and trim each one differently.

## Grab the right part

| Grab here | What happens |
| --- | --- |
| Name strip across the top of a clip | Click to select the clip. Drag to move it along the track or to another row. Shift-click or Ctrl-click another strip to add or remove that clip. |
| Waveform (the picture of the sound) | Click to place the start marker and clear the selection. Drag across the sound to select a stretch of time. Drag across rows to include more tracks. Ctrl+Alt-drag to slide the sound inside the clip. |
| Left or right edge, halfway down | Drag inward to trim. Drag back out to reveal more of the original recording, up to the end of the file. |
| Small square just under the name strip | Pull the left one to the right to fade in, or the right one to the left to fade out. Zoom in if you can't see the handles. |

**Watch where you drop.** Moving a clip over another on the same track replaces the covered
part. Use **Undo** if you lose a phrase. To hear both at once, put them on separate tracks.

## Make a cut

Select a name strip, then click the numbered ruler above the tracks where you want the cut.
Choose **Split** at the bottom. Both pieces stay selected. Click just one name strip before
moving or deleting that piece.

For a break in the middle, drag across the waveform and press **Delete**. The music after
the gap stays in time. To repeat a section instead, select it and use the
[duplicate shortcut](shortcuts.md).

## Slide the sound inside a clip

To bring a drum hit onto the beat without moving the clip, hold **Ctrl+Alt** and drag the waveform. On a Mac, hold
**Command+Option**. The edges stay where they are and the sound moves with the pointer. It stops where the recording
begins or ends, so trim the clip first if nothing is hidden behind its edges.

The sound moves freely. Hold **Shift** too to move it by whole grid steps. All selected clips slide together, each as far as
its recording allows. Notes slide the same way: those pushed past an edge are kept, and come back when you slide them back.
**Esc** gives up while you drag. From the keyboard, press **Ctrl+K** and type "slide".

## Cut a loop at its hits

Right-click one audio clip and choose **Cut at hits…**. The lines over the waveform show where it will be cut.

- **Hits** cuts at each drum hit. **More hits** and **Fewer hits** change how quiet a hit may be.
- **1/4** to **1/32** cut on the grid instead, or at a hit that lies close to a grid line.
- **Move hits to the grid** tightens a loose loop: each hit starts exactly on its nearest line. Leave it off to keep the
  loop sounding as it was.

Press **Cut** for one clip per slice. Mute, move or repeat them like any other clip. One **Undo** brings the loop back.

## Blend two clips

Where two audio clips touch, a **crossfade** turns one into the other without a hard cut.

- Drag the small fade square of either clip across the edge into the other clip. The further you drag, the longer the
  crossfade. To change it, drag the square at either end of the crossing lines. Drag it back to the edge to remove it.
- Or select both clips, right-click and choose **Crossfade** for a short one of a tenth of a second. **Remove crossfade**
  takes it away.

The clips stay where they are. Each plays on a little beyond the edge, so at least one of the recordings needs sound there
that you trimmed away. If there is none, Bloodline tells you. Moving a clip away, trimming the edge between them or
setting a normal fade there ends the crossfade. Shortening a clip can shorten it.

## Name the parts of your song

Place the start marker where a part begins and press **Shift+M**, or right-click the numbered
ruler there and choose **Name this part**. Type a name, such as Verse, and press **Enter**.
The part lasts until the next name. The song map at the top shows where each one begins.

- Click a name to go there. **Shift+Page Up** and **Shift+Page Down** go from part to part.
- Double-click the ruler beside a name to loop that part.
- Drag a name to move where the part begins. Double-click it to rename it, or right-click it for a colour or **Delete**.

Clips and time selections snap to the beginning of a part. The names stay on their bars when
you move clips. **Insert silence here**, **Remove this time** and **Repeat this time** take them along.

## Repeat a clip

Hold **Alt+Shift** and drag the right edge of a clip. The copies appear as you drag.
Drag back to remove copies before you let go. The edge snaps like a trim. Turn off
**Snap** to stop between grid lines. The last copy is cut where you stop.

For a set number of copies, right-click a selected clip or time range and choose **Repeat…**.
Type the number of **extra copies** and press **Enter**, or choose **To the end of the song**
or **To the end of the loop**. The song ends at the last clip. A group of clips repeats as a
pattern, keeping the gaps between clips.

If the pattern length is within a hundredth of a beat of a whole number of beats, each
copy starts on that spacing so the timing stays steady. Copies replace audio in their way,
just like pasting. One **Undo** restores everything.

## Fine adjustments

Select a clip to see its details at the bottom. If they're missing, make the browser window
taller. Click a value, type and press **Enter**. **Start** moves the clip. **End** and
**Length** trim its right edge. In 4/4, `3.1.1` means the start of bar 3, while a length of
`2.0.0` means two whole bars. Enter fades in seconds.

On the right, drag a track name up or down to change the order. Double-click it to
open the track's effects at the bottom. **Clip** there shows the track's clip at the start marker,
or else its first one. To rename the track, click its name and press **F2**, or right-click it.
Its triangle opens a menu with colours, **Duplicate** and **Delete**.

## Keep notes with the song

Open **Notes** from the **Project** menu or by pressing **Ctrl+K** and typing `Notes`.
The panel stays open beside the arrangement while you play or record. Everything you write
is plain text saved with the project, including line breaks, accents, right-to-left text
and emoji.

- Write a bar number such as `bar 12` to get a clickable **Bar 12** button that jumps the
  start marker (and the playhead while playing) to the start of that bar.
- Press **Enter** to start a new line, **Backspace** at the start of a line to join it with
  the line above, and **Up** / **Down** to move between lines.
- **Ctrl+Z** inside the Notes text field undoes your typing without undoing changes to the
  song, and song undo never erases your notes.
- Notes hold up to 16,384 bytes. A warning appears once you reach 75% of the limit.

