# The arrangement

[First song and guide index](README.md) · [Time and tempo](time.md) · [Shortcuts](shortcuts.md)

Time runs from left to right. Each row is a [**track**](words.md#track). A [**clip**](words.md#clip) plays part or all
of a recording or a list of notes. Several clips can use the same recording.
To hear clips together, place them on separate tracks at the same [bar](words.md#bar), or try them
in the [clip launcher](launcher.md).

## Grab the right part

![The name strip across the top of the pink Backbeat melody clip. Drag here to move it.](arrangement.png)

| Grab here | What happens |
| --- | --- |
| Name strip across the top of a clip | Click to select. The start marker goes to the beginning of the clip, so **Space** plays from there; a song that is playing goes on. Shift-click or Ctrl-click to add or remove a clip. Drag to move the selection. Ctrl-drag makes a copy. |
| [Waveform](words.md#waveform) or empty space | Click to place the start marker and clear the selection. Drag to select a stretch of time. Drag across rows to include more tracks. Ctrl+Alt-drag slides the sound inside the clip. |
| Left or right edge, halfway down | Drag inward to trim. Pull back out to reveal more of the recording, up to its end. |
| Square just below the name strip | Pull the left one right to fade in. Pull the right one left to fade out. Zoom in if you can't see the handles. |

**Watch where you drop.** Moving or copying a clip over another on the same
track replaces the covered part. Use **Undo** if you lose a phrase. Put clips
on separate tracks to hear both at once.

Select a clip to see its details at the bottom. Close other panels or make the
window taller if needed. Click a value, type and press **Enter**. **Start** moves
the clip. **End** and **Length** trim the right edge. In 4/4, `3.1.1` means the
start of bar 3. A length of `2.0.0` means two whole bars. **Start** and **End** also take a time, such as `2:14.5` or `134 s`, and one with
frames: `00:02:14:12`. That counts like the clock of the video, or as timecode if **Preferences › Sync** uses it. For audio, enter
[**Gain**](words.md#gain) in decibels and **Fade in** or **Fade out** in seconds.

## Find your place

The thin strip below the top buttons is a map of the song. Drag the box to move
around. Pull a side of the box to zoom. Double-click the map to see the whole song.

You can also drag the numbered ruler sideways to scroll, down to zoom in or up
to zoom out. Right-click the ruler to show **Bars**, **Time** (minutes and seconds)
or **Both**. Press **Z** to see the selection up close, or the [loop](words.md#loop) if nothing
is selected. **Shift+Z** goes back to the previous view.

Hold **Alt** and drag across the numbers on the ruler to find a breath or the start of a hit by ear.
Move either way. Hold still to repeat a short piece softly. Let go to stop and leave the start marker there.
Hold **Shift** too when you start to hear just the selected clip or track. Press **Alt** with the left or right square bracket
to step back or forward by 50 milliseconds and hear one piece.

Listening stops normal playback. It uses the recordings and their faders, leaving out instruments, effects,
sends and automation. You cannot do it while recording.

## Cut, copy and join

Right-click a clip or inside your selection. The entries keep their places, and those that do not suit the
selection are grey.

- **Cut** takes the selection out. **Copy** leaves it in place. Right-click empty
  space on the destination track and choose **Paste**. The marker moves to the
  end of the copy, ready for another paste.
- **Delete** leaves a gap. Later music stays in time.
- **Split** cuts selected clips at the start marker. Select the clips first, then click
  the ruler to set the marker inside them. Both pieces stay selected. With a time selection,
  Split cuts at both ends of the range. A held note goes on in the piece after the cut.
- **Edit › Join** puts two continuous pieces of the same file back together. They must
  touch on one track, have matching gain, both be [muted](words.md#mute) or neither, and have no fades where they meet.
- **Edit › Rename** changes the selected clip's name. **Select all clips** in the menu of an empty place, or **Ctrl+A**, selects the
  whole [arrangement](words.md#arrangement). **Time › Loop selection** [repeats a passage](time.md) during playback.
- **Edit › Colour…** gives all selected clips a colour of their own, for example for the choruses. It
  stays with copies and pieces, and on another track. **Like the track** takes it away again.
- **Mute** silences the selected clips and keeps them in place, to try a verse without its second guitar. Press
  **Alt+M**, or right-click and choose **Edit › Mute**; the same makes them sound again. Muted clips are pale. They are silent in playback,
  exports, [frozen](words.md#freeze) tracks, [MIDI](words.md#midi) files and sheet music, and stay muted when you move, split or copy them or put them into the
  [launcher](launcher.md). A cell there has **Edit › Mute** in its own menu.
- **Notes › Edit notes** opens a [note clip](notes.md). **Notes › Export MIDI** saves the notes
  from the selected note clips.

## Make copies

**Duplicate** puts one copy straight after your selection. For more, choose
**Time › Repeat…**. Type the number of **Extra copies** and press **Enter**. Or choose
**To the end of the song** or **To the end of the loop**. The last copy stops
at that point. The end of the song is the end of the last clip.

A group of clips repeats as a pattern, keeping the gaps. If the pattern is
within a hundredth of a [beat](words.md#beat) of a whole number of beats, the copies start on
that whole-beat spacing. One **Undo** removes the copies and restores anything
they covered.

For one clip, hold **Alt+Shift** and drag its right edge. Pull back to remove
copies before you let go. The edge still snaps. Turn **Snap** off to finish
between [grid](words.md#grid) lines.

## Copies that change together

Press **Ctrl+Shift+D**, or right-click a clip and choose **Edit › Duplicate linked**. The copy shares what is in the clip: change
a note in one and it changes in all, in one step for **Undo**. For audio that is the gain, the level line, the [pitch](words.md#pitch) and the
[tempo](words.md#tempo), whether they are muted, and the fades of copies that show the same part. Linked clips have a mark of two squares beside the name. Select one and
the others get a faint outline.

- Each copy keeps its own place, length, name and colour. If you split one, both pieces stay linked. Only if a held
  note is cut does the piece after the cut change on its own from then on, so that it can play the rest of the note.
- **Edit › Make independent** lets the selected copies change on their own again. The others stay linked.
- **Edit › Copy linked to launcher** does the same with a cell of the [clip launcher](launcher.md).
- **Duplicate**, **Copy** and **Repeat…** make independent copies, as before.
- An [effect](words.md#effect) or another tool that makes a new sound for the clip reaches the copies that show the same part. The
  others keep the old sound and become independent.
- If a copy is on a frozen track, unfreeze that track before you change any of them.

## Keep clips together in a box

A [chorus](words.md#chorus) of ten clips on six tracks is easier to move as one thing. Select the clips, right-click one and choose
**Edit › Put into a box**, then type a name. A thin frame with that name shows what belongs together.

- Click any clip in the box to select them all. Move, copy, repeat, colour or delete them as usual.
- A copy is a box of its own. **Split** at the start marker cuts the box in two.
- Double-click a clip to open the box. Now you can change single clips. Click beside them to close it again.
- What you record or drop inside the frame does not join the box.
- **F2** renames a selected box. **Edit › Take the box away** leaves the clips where they are.

A box only groups. It changes nothing in the sound, the [automation](words.md#automation) or an export.

## Lock what is finished

One wrong drag on a full page can move a part you were happy with. Right-click a clip and choose **Edit › Lock**, or do it with several
selected. A track has **Freeze and flatten › Lock** in its own menu. A small padlock shows what is locked.

- A locked clip plays, and you can select, listen to and copy it. You can't move, cut, delete or edit it, or put another clip over
  it. A copy is not locked.
- You can still mute it and change its gain.
- The lock of a track holds for its clips, its cells in the [clip launcher](launcher.md), its instrument, effects and their
  automation. Volume, [pan](words.md#pan), mute, [solo](words.md#solo) and [sends](words.md#send) stay free. The lock of a group holds for every track in it.
- If you try to change something locked, the line at the bottom says what is locked. Click **Unlock** there, or choose **Unlock** in
  the menu.
- **Insert silence here**, **Remove this time**, **Repeat this time** and a new order of the parts change the whole song, so locked clips move
  along and nothing gets out of step. If such a change would cut a locked clip or remove it, nothing changes, and the line at the bottom says so.
- A recording never overwrites a locked clip. It goes to a new track below, with the same sound.

## Work with tracks

Right-click empty space for **Add audio track** or **Add instrument track**.
The second gives you a [synth](words.md#synthesiser). **New note clip** starts a [part to edit](notes.md).

Drag a track name on the right to reorder the rows. Drag the bottom edge of
a track header to change its height. The triangle before the name folds the
row. Alt-click it to fold or open all the rows. This browser remembers for each song which are folded. While all are folded, new tracks come folded too. Double-click the name for effects.

A clip on a folded row has two parts too. Drag its name to move it. Drag from the notes or the wave
below the name to select time, also across several rows. A click selects the clip from either part.
With a finger, a drag moves the clip from anywhere.

Right-click a track name or open its small menu.

- To work on several tracks at once, Shift-click another track name to select all from one to
  the other, or Ctrl-click to add or remove one. Mute, solo, colour, group, duplicate and
  delete then act on all of them.
- Choose a colour, **Rename**, **Duplicate** or **Delete**. Here the command
  affects the track and its clips. **Instrument** opens the sound controls
  for an ordinary track. **New note clip** opens an empty clip for writing notes.
- **Tracks together › Colour by kind…** gives drums, basses, voices and seven other kinds a colour each. The kind
  comes from the instrument, then the name, then the sound file, what [First balance](mixing.md)
  heard, and the notes. Press a kind, then a colour for it; this browser keeps them for all songs. Tracks that you gave a colour stay
  as they are unless you tick **Also change tracks with a colour of their own**. One Undo takes it back. Tick **New tracks get the colour of their kind** and new tracks follow by themselves. The same window opens
  with **Colours of tracks…** in Preferences, under **Appearance**.
- An icon before the name shows the kind of instrument, a wave for recordings or a plug for a hardware synth, where the name leaves room for it.
- **Group** puts the track in a new group. **Tracks together › Ungroup** keeps the members.
  With a [return track](words.md#return-track) present, **Send and delay › Send to…** routes a copy of the sound to it.
  See [Mixing](mixing.md).
- **Show automation** opens [lanes](automation.md) for volume and other controls. **Freeze and flatten › Freeze**
  replaces a heavy chain of effects with [finished audio](mixing.md).
- **Export › Send as a file…** prepares [tracks to share](sharing.md). **Export › Export MIDI**
  saves the track's notes when it has note clips.

## Blend two clips

Where two audio clips touch, a [**crossfade**](words.md#crossfade) turns one into the other without a hard cut.

- Drag the small fade square of either clip across the edge into the other clip. The further you drag, the longer the
  crossfade. To change it, drag the square at either end of the crossing lines. Drag it back to the edge to remove it.
- Or select both clips, right-click and choose **Edit › Crossfade** for a short one of a tenth of a second. **Remove crossfade**
  takes it away.

The waves are drawn as loud as you hear them, and the paler wave is the other clip. Select a clip to see **Crossfade in** or
**Crossfade out** below the tracks. Type another length there, or drag the square at the end of the blend in the big waveform.
The button beside the length chooses the curve:

- **Equal loudness** suits almost everything, and is what a new crossfade has.
- **Straight** is a little quieter in the middle.
- **Quick** is quiet in the middle, for a break between two different sounds.

You can also drag the line itself up or down, here and at an ordinary fade. A fade can be **Round**, **Straight** or **Quick**.

If you change the tempo of the song, blended clips stay together: the left one gets longer or shorter. A copy of a clip
blends only with clips that were copied together with it.

The clips stay where they are. Each plays on a little beyond the edge, so at least one of the recordings needs sound there
that you trimmed away. If there is none, Bloodline tells you. Moving a clip away, trimming the edge between them or
setting a normal fade there ends the crossfade. Shortening a clip can shorten it.

## Shape the level inside a clip

For a word that is too loud, or a swell that belongs to one clip, select the clip and turn on **Level line** in its details at
the bottom. A blue line appears over the waveform.

- Click the line to add a point, up to 32 in a clip. Drag a point up for louder or down for quieter.
- The middle is the level the clip had, the top is twice that (+6 [dB](words.md#db)) and the bottom is silence. A point stops for a moment
  at the middle; hold **Alt** to place it close by.
- Double-click a point to remove it.
- Drag the round handle in the middle of a line up or down to [bend the line](automation.md). Double-click the handle to make it
  straight again.
- Without a mouse, press **L** and use the [keys for points](shortcuts.md).

The waveform shows the result. The line adds to the clip's gain and fades, and moves with the sound when you move, copy, cut
or reverse the clip. It stays when you switch **Level line** off, which only hides it. Tools such as **Clean up…** work on the
recording without the line, which then works on the result; you hear it in **Before** and **After**. Loops in the
[clip launcher](launcher.md) have a line too.

## Slide the sound inside a clip

To bring a drum hit onto the beat without moving the clip, hold **Ctrl+Alt** and drag the waveform. On a Mac, hold
**Command+Option**. The edges stay where they are and the sound moves with the pointer. It stops where the recording
begins or ends, so trim the clip first if nothing is hidden behind its edges.

The sound moves freely. Hold **Shift** too to move it by whole grid steps. All selected clips slide together, each as far as
its recording allows. Notes slide the same way: those pushed past an edge are kept, and come back when you slide them back.
**Esc** gives up while you drag. From the keyboard, press **Ctrl+K** and type "slide".

## Cut a loop at its hits

Right-click one audio clip and choose **Sound › Cut at hits…**. The lines over the waveform show where it will be cut.

- **Hits** cuts at each drum hit. **More hits** and **Fewer hits** change how quiet a hit may be.
- **1/4** to **1/32** cut on the grid instead, or at a hit that lies close to a grid line.
- **Move hits to the grid** tightens a loose loop: each hit starts exactly on its nearest line. Leave it off to keep the
  loop sounding as it was.

Click a piece to hear it, or press **1** to **9**. To move a cut, drag the top of its line. A double click adds a line and a
right click takes it away. From the keyboard, go to the waveform: the arrow keys choose a piece and play it, and with
**Shift** they move the line before it. **Add line** cuts the chosen piece in the middle. Lines that you changed by hand stay
when you change the sensitivity.

Press **Cut** for one clip per slice. Mute, move or repeat them like any other clip. One **Undo** brings the loop back.

To make the loop [swing](words.md#swing), select its clips and choose **Time › Groove…**: see
[Swing and groove](groove.md).

## Cut and place many clips at once

Select clips, or drag across time on the tracks, then right-click. Every line is one step for **Undo**, and automation
goes along with the clips that move.

**Time › Split at every…** cuts all of them at once: at every beat or bar, every 2, 4 or 8 bars, at the
named parts of your song, or where other chosen clips begin. Groups of bars count from the bar line nearest to the
start of the first clip. With selected time, only the clips in it are cut.

**Time › Place clips…** puts them in order:

- **One after another** closes the gaps, or leaves a beat or a bar between them. The first clip stays. Clips that sound at the
  same time, such as several microphones on a drum kit, stay together.
- **Spread evenly** lets three or more clips begin at equal distances between the first and the last.
- **Swap** lets two clips change places. For whole stretches of the song, select time on one or more tracks and choose **Swap**,
  then select where the other stretch begins and choose **Swap** again. Both get the length of the first.
- **Fill the selected time** repeats the clip before it on every selected track, up to the end of the selection.
- **To the start of the next bar** moves the chosen clips together, so that the first begins there.
- **To the start marker** moves them to the marker, also between two grid lines, such as a frame of a [video](files.md).

As when you drag, a clip replaces what lies where it lands. All of this is in the search too (**Ctrl+K**), and you can give each
line a key of its own under **Preferences › Keyboard**.

## Show only the tracks you need

A song with many tracks is mostly scrolling. Press **Tracks…** above the track names, or press **Ctrl+K** and type "show
tracks". A line opens above the first track. [Show only some tracks, or all again](app)

- Type part of a name. The name of a group stands for all tracks in it.
- Or press **Choose** for **Playing now**, **Selected**, **With recordings**, **With notes**, **Armed** or **Muted or solo**. The
  choice is made once: it does not change while the song plays.
- The line says how many tracks are hidden. **Show all tracks** brings them back.
- To keep a choice, press **Choose**, type a name at the bottom and press **Keep**. A song keeps up to eight views. **Alt+1** to
  **Alt+8** show them, and you can change these keys in the preferences. This browser keeps them with the song, so they are not
  in a saved file.

A track in a group can show without its group. New tracks always show. The [mixer](mixing.md) has the same tracks; press
**All tracks** at its top to see all strips there. The clip [launcher](words.md#launcher) always has every track.

**Hidden tracks still play, and nothing happens to them unseen:**

- Selecting leaves them out: **Select all clips**, dragging across rows, and Shift+click on tracks. So **Delete**, **Cut** and
  **Duplicate** leave them alone.
- What can only be done to all of them asks first: **Insert silence here**, **Remove this time** and **Repeat this time**, and
  deleting a group with hidden tracks in it.
- If you paste or move clips onto a hidden track, or go to one with the search, it comes back.

## Edit the microphones of a drum kit as one

Select the tracks with Shift or Ctrl, right-click one of them and choose **Tracks together › Edit together**. On a group it
joins the tracks inside. A thin line beside the colour of the headers shows which tracks belong together.

Click a clip and those at the same place on the other tracks are selected too. Moving, trimming, splitting, fading, copying,
deleting, sliding the sound inside, and choosing or deleting takes then change all of them alike, so the microphones stay in time with
each other. A track without a clip there stays as it is. Volume, pan and effects remain separate.

To change one clip alone, hold **Alt** while you press it. The same entry takes the tracks apart again.

To tighten the playing, choose **Tracks together › Find hits here** on the tracks that show the hits best, such as the kick and
the snare. Then choose **Tracks together › Put hits on the grid** in the menu of one of them or of their group. To do it to one clip, or
only half way, select the clip, press **Ctrl+K** and choose **Put hits on the grid 50%** or **100%**. All tracks are cut at the same moments and moved by the same amount. Nothing is stretched, because that would change each recording in its own way. A
short gap is filled with the sound from just before the next hit. **Beats… › Straighten** works the same way for a whole take.
The recordings need to be near the tempo of the song: otherwise choose **Use this tempo** first.

## Keep notes with the song

Open **Play and write › Notes** from the **Project** menu or by pressing **Ctrl+K** and typing `Notes`.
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
