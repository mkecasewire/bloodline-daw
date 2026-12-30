# Files and formats

[Your first song](README.md) · [Saving and backups](storage.md) · [Swap tracks](sharing.md)

Click the project name at the top left to open the project menu. Use **Open file** for a
saved Bloodline song. To bring sounds into the current song, choose an import command instead.

## Place a recording

- To line up several recordings, stop playback. Click the numbered ruler where they should
  start. Choose **Import audio** and select the files together. They start at the marker
  on separate tracks. A selected empty track can take the first file.
- The **+** beside **Project audio** opens the same picker. During playback a file can land
  at the moving playhead. Stop first if the position matters.
- To place a sound by hand, drop a file on a track or below the tracks to make a new one.
  Drop several files together on an existing track to put them end to end.
  Dropping a clip over another can replace the part it covers.

Watch **Importing** at the bottom left. Bloodline may set the tempo from the first clip
if the project is still at 120 BPM. If the estimate is wrong, **Undo** the tempo change
to keep the clip. See [Time and tempo](time.md).

The browser decodes the audio. WAV, MP3 and FLAC work in Chromium. If the browser cannot
read a file, try saving a mono or stereo WAV in the program that made it.

## Listen before placing a clip

Click a name in **Project audio**. The triangle below the list plays the file from the
start. Click the square to stop. The slider changes only the preview volume. Turn on
**Auto** to hear each file as you select it. With a file focused, use the up and down arrows.

Type part of a name in **Filter by name**. Clear the field to see the full list.
The count and size at the bottom still include hidden files.

Drag a name onto the arrangement to reuse the whole recording, even if you trimmed the
original clip. Double-click to add it at the start marker on an empty or new track.

A blue bar marks files used by audio clips. **Remove unused** asks before clearing unused
audio from the project. **Remove files** cannot be undone. Files needed for undo or redo
stay. This does not delete the originals on your computer.

## Import MIDI

Choose **Import MIDI** or drop a `.mid` or `.midi` file on the arrangement. Each part
with notes gets its own track. Open a clip to [edit its notes](notes.md).
An empty song can take the tempo and meter at the first note. In a song with clips,
the new notes follow your tempo.

Channel 10 plays the drum machine. Notes without a matching pad can be silent.
Other parts start with a synth. The file's instrument choices, pedal and controller
moves, pitch bends, aftertouch, lyrics and markers do not carry over.
Check the status line for anything left out, including changes of tempo or meter.

## Import from Ableton Live

**Save a copy** of your current project first. Importing a Live set replaces it.
You cannot undo this.

1. Choose **Import from Ableton…** and select the `.als` file.
2. Check the list of recordings. Use **Choose folder…** to point to the audio on your computer.
3. Choose **Import** once the files are found. If you continue with missing files, the affected clips can be silent. **Cancel** keeps your current project.
4. Check the report of anything left out, then click **Close**. Listen through the song. The importer brings over arrangement audio. Do not count on Live instruments or effects sounding the same.
