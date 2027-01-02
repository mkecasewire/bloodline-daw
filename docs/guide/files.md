# Files and formats

[Your first song](README.md) · [Saving and backups](storage.md) · [Swap tracks](sharing.md)

Click the project name at the top left to open the project menu. Use **Open file** for a
saved Bloodline song. To bring sounds into the current song, choose an import command instead.

## Place a recording

![In the project menu, Import audio is the first item under Import.](files.png)

- To line up several recordings, stop playback. Click the numbered ruler where they should
  start. Choose **Import › Import audio** and select the files together. They start at the marker
  on separate [tracks](words.md#track). A selected empty track can take the first file.
- The **+** beside **Project audio** opens the same picker. During playback a file can land
  at the moving playhead. Stop first if the position matters.
- To place a sound by hand, drop a file on a track or below the tracks to make a new one.
  Drop several files together on an existing track to put them end to end. If their names or equal lengths say that they are microphones of one talk, the line at
  the bottom offers **Put each on a track of its own**, all beginning together.
  Dropping a [clip](words.md#clip) over another can replace the part it covers.
- To collect sounds first, drop a whole folder, or choose **Import › Import a folder…** in the menu beside
  the project name. Its audio, and the sound of its videos, goes to **Project audio** and not into the
  [arrangement](words.md#arrangement). The same happens when you drop or choose five or more files. **Stop import** keeps what has come in.

Watch **Importing** at the bottom left. Bloodline may set the [tempo](words.md#tempo) from the first clip
if the project is still at 120 [BPM](words.md#bpm). If the estimate is wrong, **Undo** the tempo change
to keep the clip. See [Time and tempo](time.md).

## Which files work

[WAV](words.md#wav) and AIFF files work in every browser. The browser decodes the rest: MP3 and FLAC work in Chromium. If it cannot
read a file, try saving a [mono](words.md#mono) or [stereo](words.md#stereo) WAV in the program that made it.

To turn many files into another format without a song, use [Convert files…](app). [Export](export.md) says how, and what a new file can keep.

## Listen before placing a clip

Click a name in **Project audio**. The triangle below the list plays the file from the
start. Click the square to stop. The slider changes only the preview volume. Turn on
**Auto** to hear each file as you select it. With a file focused, use the up and down arrows.

Type part of a name in **Filter by name**. Clear the field to see the full list.
The count and size at the bottom still include hidden files.

Drag a name onto the arrangement to reuse the whole recording, even if you trimmed the
original clip. Double-click to add it at the start marker on an empty or new track.

Hold **Ctrl** (**Cmd** on a Mac) and click more names to select several, or **Shift** to select all up to there. With the keyboard, hold
**Shift** and use the up and down arrows. The triangle then plays them one after the other, and below it **To tracks** puts each on a new
track at the start marker, **Save** gives you a ZIP of WAV files, and **Remove** asks and then removes those that the song does not need.

## Replace a recording everywhere

A better snare, a voice cleaned in another program or a new mix of the band can take the place of a recording in the whole song at once.
Click it in **Project audio** and choose **Replace…** below the list, or right-click it. For a selected clip, use
[Replace a recording everywhere…](app), and for the recordings of an instrument with zones, **Replace…** in its zone panel.

- Choose a file, or click another recording of the song. All clips, cells of the launcher, samplers, drum pads with their layers, zones
  and rooms that play the old one get it, and so do settings that wait in **B** or in a kept mix.
- Edges, fades, stretch marks and level lines stay. The panel lists what does not fit: clips that become shorter, that go off the beat
  because the new one has another tempo, or that have nothing to play in it. The last ones keep the old recording.
- If the new one has the same content but begins earlier or later, **Line them up** keeps every sound at its place.
- **Listen in the song** plays the first place with the new one. Nothing is kept before you click **Replace**.
- A frozen track that plays the old recording is no longer frozen. The panel names it, so that you can freeze it again.
- What was made from the old recording stays as it is: covered words, split parts, waves for the wavetable and tracks turned into audio.

One **Undo** brings back every place. The old recording stays in the song until you remove it with **Remove unused**.

## Remove files that nothing uses

A blue bar marks files used by audio clips. **Remove unused** asks before clearing unused
audio from the project. **Remove files** cannot be undone. Files needed for undo or redo
stay. This does not delete the originals on your computer.

A file that a tool made from a clip has the name of the track in front, such as **Voice - Correct pitch**.

## Open a folder of single tracks as a song

Bands and remix contests often send one recording for each track. Drop the folder: its files go to **Project audio**, and the line at the
bottom offers **Open as the tracks of one song**. Nothing in the song changes before you choose **Open as a song** in the window.

- The offer comes for three or more recordings of 40 seconds or longer that are about the same length. For others, use
  [Open files as the tracks of one song…](app), which takes every file in Project audio that the song does not use.
- Names lose their numbers and what all of them share, such as the title. The names tell which tracks are drums, bass, [chords](words.md#chord), melody,
  voice or [effects](words.md#effect). That gives them a colour, an order and a group. Type over a name to correct it, and choose another kind under **Taken for**.
- Tempo, bars and key are found by listening. The [grid](words.md#grid) moves to the music and nothing is stretched. Names
  such as Kick, Snare and Bass help. If the tempo is wrong, for example half as fast, click another one beside **It could be**. Click 3, 4 or 6 beside **Beats in a bar** if the
  bars are wrong; a short recording in three is easily taken for four. Take the
  tick away if none is right. Beside tempo and key you read whether they are sure or guessed. A key without a tick is only a guess. A song that has other clips already keeps its own.
- Silent files, files with the same sound as another and what may be a mix of the whole song have no tick at first. Whatever has no
  tick stays in Project audio.
- Two mono files called L and R become one stereo track, unless you click **Divide** beside it. Files that say when they were recorded keep their distance from each other;
  all others start together.

One **Undo** takes the song apart again and keeps the files.

## Put recordings where they were recorded

Many recorders and studio programs write a time into their WAV files. If new files have one, the line at the bottom offers
**Put them where they were recorded**. All go to their time at once, and one **Undo** takes it back.

- Files that are not in the song yet get a track each. A clip that would cover another also gets a track of its own.
- For one clip, right-click it and choose **Time › Put it where it was recorded**. For all files, choose
  **Import › Put files where recorded** in the project menu.
- Times of an hour or more come from a clock or a film. Then the first file goes to the start marker, and the others keep
  their distance from it.
- Bloodline keeps the times with the audio of the song in this browser. A copy of the song and a `.bloodline` file do not have them.

## Write music for a video

Drop one video on the arrangement. It opens in a small window and keeps step with the song when you play, jump or
[loop](words.md#loop). Drag its title to move the window and its corner to resize it.

- **Starts at** says where the video begins. Type a bar such as `5.1.1`, or click **At the marker**.
- **Sound on a track** puts the sound of the video on a new track. The window itself is silent. The sound moves along with
  **Starts at** unless you moved or cut it. The link now survives reopening the song. Unfreeze this track before moving the video.
- The cross hides the window. Choose **Import › Video** in the project menu to show it again.
- **Remove** takes the video out of the song. **Undo** brings it back.

A strip under the ruler shows pictures as the browser reads them. Thin lines mark strong cuts. Click there to
move the start marker, or drag a clip or part close to a cut to snap to it. Hold **Alt** to ignore snapping.
The strip looks for cuts in view. **Next cut in the video** can keep looking beyond it. Quick flashes, subtle cuts and two cuts less than half a second apart can be missed.

- Click the **fps** button until it matches the file. **Alt+,** and **Alt+.** step one picture back and forward.
  The clock beside the pictures and the **Time** ruler show hours, minutes, seconds and frames, counting every frame.
- **Alt+Shift+.** and **Alt+Shift+,** go to the next and the previous cut. **W** shows the whole film, and then every cut is looked for.
- To put a sound on one picture, select its clip, go to the picture and choose **Time › Place clips… › To the start marker**.
- **Mark this moment** lets you name a part at the marker, or at the playhead while playing. If you change the tempo, names on
  a cut or between two sixteenths stay at their picture, as does the sound of the video, also in pieces. Notes keep their beats.
- In a song with one steady tempo, select a time range between two moments in the video. **Fit tempo** puts a whole [beat](words.md#beat)
  on each end. It can change the tempo between the start of the video and the first moment too. **Undo** takes it all back.
  Then select from the end of that range to a later moment and press **Fit tempo** again, so that the music meets one cut after another.
- With a video, the button **Use … BPM** of a clip asks before it changes a tempo that was set or fitted.

The song remembers the name and start of the video, but a saved song file does not hold the pictures. This browser keeps
the video if there is enough room. Otherwise the window asks for the file by name when you open the song. To put the finished music
under the picture, turn on **With the video** when you [export](export.md).
