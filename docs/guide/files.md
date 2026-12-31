# Files and formats

[Your first song](README.md) · [Saving and backups](storage.md) · [Swap tracks](sharing.md)

Click the project name at the top left to open the project menu. Use **Open file** for a
saved Bloodline song. To bring sounds into the current song, choose an import command instead.

## Place a recording

![In the project menu, Import audio is the first item under Import.](files.png)

- To line up several recordings, stop playback. Click the numbered ruler where they should
  start. Choose **Import › Import audio** (or click **Import audio** at the top right) and select the files together. They start at the marker
  on separate tracks. A selected empty track can take the first file.
- The **+** beside **Project audio** opens the same picker. During playback a file can land
  at the moving playhead. Stop first if the position matters.
- To place a sound by hand, drop a file on a track or below the tracks to make a new one.
  Drop several files together on an existing track to put them end to end.
  Dropping a clip over another can replace the part it covers.
- To collect sounds first, drop a whole folder, or choose **Import › Import a folder…** in the menu beside
  the project name. Its audio, and the sound of its videos, goes to **Project audio** and not into the
  arrangement. The same happens when you drop or choose five or more files. **Stop import** keeps what has come in.

Watch **Importing** at the bottom left. Bloodline may set the tempo from the first clip
if the project is still at 120 BPM. If the estimate is wrong, **Undo** the tempo change
to keep the clip. See [Time and tempo](time.md).

## Open a folder of single tracks as a song

Bands and remix contests often send one recording for each track. Drop the folder: its files go to **Project audio**, and the line at the
bottom offers **Open as the tracks of one song**. Nothing in the song changes before you choose **Open as a song** in the window.

- The offer comes for three or more recordings of 40 seconds or longer that are about the same length. For others, use
  [Open files as the tracks of one song…](app), which takes every file in Project audio that the song does not use.
- Names lose their numbers and what all of them share, such as the title. The names tell which tracks are drums, bass, chords, melody,
  voice or effects. That gives them a colour, an order and a group. Click the kind at the right to change it.
- Tempo, bars and key are found by listening. The grid moves to the music and nothing is stretched. Take the tick away if they are
  wrong. A key without a tick is only a guess. A song that has other clips already keeps its own.
- Silent files, files with the same sound as another and what may be a mix of the whole song have no tick at first. Whatever has no
  tick stays in Project audio.
- Two mono files called L and R become one stereo track. Files that say when they were recorded keep their distance from each other;
  all others start together.

One **Undo** takes the song apart again and keeps the files.

## Put recordings where they were recorded

Many recorders and studio programs write a time into their WAV files. If new files have one, the line at the bottom offers
**Put them where they were recorded**. All go to their time at once, and one **Undo** takes it back.

- Files that are not in the song yet get a track each. A clip that would cover another also gets a track of its own.
- For one clip, right-click it and choose **Time › Put it where it was recorded**. For all files, choose
  **Import › Put files where recorded** beside the project name.
- Times of an hour or more come from a clock or a film. Then the first file goes to the start marker, and the others keep
  their distance from it.
- Bloodline keeps the times with the audio of the song in this browser. A copy of the song and a `.bloodline` file do not have them.

## Which files work

WAV and AIFF files work in every browser. The browser decodes the rest: MP3 and FLAC work in Chromium. If it cannot
read a file, try saving a mono or stereo WAV in the program that made it.

## Write music for a video

Drop one video on the arrangement. It opens in a small window and keeps step with the song when you play, jump or
loop. Drag its title to move the window and its corner to resize it.

- **Starts at** says where the video begins. Type a bar such as `5.1.1`, or click **At the marker**.
- **Sound on a track** puts the sound of the video on a new track. The window itself is silent.
- The cross hides the window. Choose **Finish and share › Video** in the project menu to show it again.
- **Remove** takes the video out of the song. **Undo** brings it back.

A strip under the ruler shows pictures as the browser reads them. Thin lines mark strong cuts. Click there to
move the start marker, or drag a clip or part close to a cut to snap to it. Hold **Alt** to ignore snapping.
The strip looks for cuts in the visible part. Quick flashes, subtle cuts and two cuts less than half a second apart can be missed.

- Click the **fps** button until it matches the file. **Alt+,** and **Alt+.** step one picture back and forward.
  The clock beside the pictures and the **Time** ruler show hours, minutes, seconds and frames, counting every frame.
- **Alt+Shift+.** and **Alt+Shift+,** go to the next and the previous cut. **W** shows the whole film, and then every cut is looked for.
- To put a sound on one picture, select its clip, go to the picture and choose **Time › Place clips… › To the start marker**.
- **Mark this moment** lets you name a part at the marker, or at the playhead while playing.
- In a song with one steady tempo, select a time range between two moments in the video. **Fit tempo** puts a whole beat
  on each end. It can change the tempo between the start of the video and the first moment too. **Undo** takes it all back.
  Then select from the end of that range to a later moment and press **Fit tempo** again, so that the music meets one cut after another.

The song remembers the name and start of the video, but a saved song file does not hold the pictures. This browser keeps
the video if there is enough room. Otherwise the window asks for the file by name when you open the song. To put the finished music
under the picture, turn on **With the video** when you [export](export.md).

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

## Use the built-in sounds

Click **Sounds** beside **Project audio**. Click a group, such as **Kicks** or **Drum loops**,
to open it, or type a name or a style, such as "house", above the list.

- Click a sound and press **Play preview** to hear it. With **Auto** on, it plays when you click it.
- Drag it to a track, below the tracks, to a cell of the clip launcher or onto a sampler or
  drum pad. Double-click it to place it at the start marker.
- Loops are made at the tempo of the song. Choose a key with **Key of the loops** below the
  list. Loops in minor stay minor, and drums have no key.
- Type the name of a set to see the loops that belong together. They share a key and their chords, so the drums, bass, chords and
  texture of one set fit at any tempo.

| Set | Style |
| --- | --- |
| **Attic** | Lo-fi and hip-hop |
| **Harbour** | House |
| **Undertow** | Trap |
| **Slipstream** | Drum and bass |
| **Boulevard** | Synthwave, with an arpeggio |
| **Courtyard** | Afro and Latin |
| **Foundry** | Techno |
| **Stairwell** | Garage |
| **Lagoon** | Afro and dancehall |
| **Skyline** | Synthwave, faster and with brass chords |
| **Glacier** | Ambient and cinematic |
| **Mirrorball** | Funk and disco |

The last six also have **Calm Drums** and **Calm Bass**. Use them for a verse or a quiet part, and the others for the chorus.
Single sounds for these styles are in the other groups: try "afro", "vocal", "build" or "cinematic" in the search.

Try "djembe" for a bass stroke and a slap, or "noise" for clicks, crackle and room sounds.
Search for "thunder" to find a swell and its matching impact. Place the end of the swell
and the start of the impact on the same beat.

**Sung notes** has forty single voices without words: held "ah", "oh", "ey" and "ooh" in low and high voices, breathy ones, short
stabs, falls and slides. Put one on a sampler to play it on the keys; the held ones are sung on C. **Sung phrases** has twenty of one or two
bars that follow the tempo and the key like the other loops. They come in five sets, each with a hook, chops, a short answer and
voices behind: **Lantern** (house), **Paperback** (lo-fi), **Neon** (garage), **Coral** (pop) and **Halo** (slow). Try "chopped",
"pitched", "breathy" or "room" in the search.

**Places** holds forty loops of 20 to 40 seconds to put behind a song: rain, wind, waves, a stream, fire, thunder far
away, crickets, birds, rooms, a train, streets, voices, applause, machines and space. Search for a word such as "water",
"night" or "city". A place keeps its length at any tempo and repeats without a gap, so you can loop its clip for as long as you like.

[Playable loops](sound.md) are notes. Drag one below the tracks for a new instrument track or onto an instrument
track to play the notes with that instrument. Other sounds become files in **Project audio**. If you change the tempo later, drag the
loop in again to get it at the new tempo.

## Use your own sample folders

Click **Sounds**, then **Add a folder…** below the list. The folder appears below the built-in groups with
the folders in it. Only the names are read, so a large collection is there quickly, and nothing is copied into the
song until you place a sound.

- Listen, drag and double-click as with the built-in sounds. With **Auto** on, the up and down arrows play one
  sound after the other.
- If a file says its tempo, in its tags or in a name such as `Break 95 BPM.wav`, you hear it at the tempo of the
  song, and in time with it while the song plays. A loop placed on a track
  follows the tempo of the song too. Files over a minute play at their own tempo.
- The field above the list searches the built-in sounds, your folders and **My sounds** at once. The names of folders
  count too, so `packs kick` finds the kicks in **Packs**.
- Click the star at the left of a chosen sound to find it under **Favourites**. **Used last** has the last fifty sounds
  that you placed.
- Click a sound under **My sounds** to put it on the track whose instrument or effects are open.
- **…** beside a folder looks for new files or removes the folder from the list. Your files are never changed.

Chrome and Edge remember the folder. After a restart they may ask again: click **Allow** beside it, or play one of its
sounds. Firefox cannot keep a folder. The names and stars stay, but click **Choose** beside the folder and choose it again
before you listen. With the Bloodline Companion app running, Firefox uses that instead: you choose the folder
once, in the companion's window. **Forget sound folders…** there takes it back.

## Find sounds that are like this one

Right-click a sound in the list and choose **Find similar…**. The nearest thirty appear, from the built-in sounds and your own folders.

- The arrow keys play one after the other. **More like this** goes on from the one you chose, and **Add to song** places it
  at the start marker.
- For a clip, right-click it and choose **Sound › Find similar…**. Only the part that the clip plays is compared.
- For a drum, right-click its pad in the **Drum machine**. **Find similar…** shows the list, and **Try the next one** also puts the
  nearest sound on the pad at once. Play the beat and press it again for the next sound. **Keep it** makes all of this one undo step;
  **Cancel** or **Esc** gives the pad its old sound back.

The first search listens to every sound once and shows the nearest so far. This can take minutes for a large
collection, and you can go on when the list has what you need. The browser remembers what it heard, so later searches are quick and only
listen to new or changed files. Loudness makes no difference. Files over 60 MB are left out, and of long ones the first 30 seconds count.

## Hear loops in the key of the song

Once the song has a [key](notes.md), your loops sound in it, both when you listen and when you place one. They move by
the fewest semitones and keep their length. A major loop in a minor song goes to the major key with the same notes.

- The key stands at the right of a file, such as **Am**. It comes from the name (`Loop_Am_120.wav`, `F#min`, or `8A` of the
  Camelot wheel) or the tags of the file. Otherwise Bloodline looks for it in the sound when you first listen. A question mark
  means that it is not sure.
- Files with a drum in the name or in that of the folder, sounds without a clear pitch and files longer than a minute never move.
- A moved clip says so below the tracks, such as **+2, was D minor**. **Go back** gives it its own key again.
- The button beside **Loops at … in** below the player has two switches. **Fit my files to the song** turns all this off, and **Best
  fitting files first** sorts each folder: the same key, its relative, the neighbours, then the others.
- Files that you drop on the tracks or take from **Project audio** follow as well, if their name has a key. If that key
  has a question mark, the clip stays as it is and shows the key. Click **Fit key** beside it to move the clip.
- When you change the key of the song, **Move the loops too…** in the same window takes them along.

## Import MIDI

Choose **Import › Import MIDI** or drop a `.mid`, `.midi` or `.kar` file on the arrangement. Each part
with notes gets its own track. Open a clip to [edit its notes](notes.md).
A song without clips takes over the tempo and time signature of the file, with all their changes.
In a song with clips, the new notes follow your tempo.

Each part gets the instrument of ours that is nearest to the one the file names, and a track
without a name is called after it. Channel 10 plays the drum machine, where notes without a
matching pad can be silent. A part without an instrument in the file starts with a synth. If the
instrument changes within a track, the notes from there get a track of their own.

Volume and pan set the mixer, and become [automation](automation.md) where they move. The sustain
pedal, modulation, pressure (aftertouch) and pitch bends carry over. A file can say how far the pitch wheel bends, up to 24 semitones;
the track then [bends as far](playing.md), and an exported file says it too. Markers become named parts of
the song, and words become its [lyrics](lyrics.md) with their times. Other controllers do not
carry over. Files in the MPE form, where each note bends on its own, come in as one part with the bends on their notes, and
tracks with such notes are exported that way. A song holds up to 200,000 notes.

If you use a SoundFont (`.sf2` or `.sf3`), its panel opens after the import. Choose the file if it is not
open, then **Use it for all parts of your MIDI file**. You can also do that later: [open the
file](soundfonts.md) and the same line is on top of its sounds.
Check the status line for anything left out.

## Import sheet music

Scores of MuseScore 3 and 4 open as they are. Sibelius, Finale and Dorico save MusicXML. Choose **Import › Import sheet
music…**, or drop a `.mscz`, `.mscx`, `.musicxml`, `.mxl` or `.xml` file on the arrangement. A preview shows the parts, the bars and the tempo, and what is left out. Then
click **Import**, or **Cancel** to leave the song as it is.

- Each part gets its own track, with its name and the instrument of ours that suits it. Drum parts play the drum machine.
- Chord symbols go to the chord line of the song, with their bass notes. If the song has chords in that place, those stay.
  A chord with more notes than ours have, such as a thirteenth, comes in as the nearest simpler one.
- Repeats, endings and jumps such as D.C. al Fine or Dal Segno al Coda are played out, also when they stand only as words in
  English or Italian. After a jump, repeats are played once. A jump to a sign that is missing ends the piece.
- Ties and triplets keep their time, and instruments such as a clarinet sound at the pitch you hear. Marks such as
  **p** and **ff** set how loud the notes are, and crescendos and diminuendos lead from one to the next. Pedal marks hold the notes.
- Grace notes, trills, mordents, turns, tremolos and slides become notes, as fast as a player would play them at this tempo. They
  take their time from their own note, so the beat stays. **Play the ornaments** in the preview turns them off.
- Arpeggios are rolled. At a fermata the tempo halves, so that the note lasts longer
  and the bars stay in place.
- A pickup bar takes the end of the first bar, so that the bars after it are where the song has its bar lines.
- A song without clips takes over the tempo, the time signature and the key. Rehearsal marks become named parts of the song, and
  lyrics go to the notes beside the song.

Scores of MuseScore 1 and 2 must first be saved again in a newer MuseScore. A change of instrument within a part, and a sign that
repeats several bars at once, stay out, and so do notes that are set not to play.

Words such as "rit." and "rall." slow the tempo down to three quarters until "a tempo" or the next tempo, in a song without clips.
Tremolos between two notes, cue notes, a fermata over a bar line and other written words are not played. The preview and the
status line count them. A file can be up to 32 MB, and 20,000 bars with its repeats.

## Paste a tune in ABC notation

Many websites have folk tunes as a few lines of text that begin with `X:` and `T:`. Copy the whole text and press **Ctrl+V** in an
empty song. In a song with clips, press **Ctrl+K**, choose [Paste a tune in ABC notation…](app) and paste into the field. You
can also drop an `.abc` file, or choose one with **Import sheet music…**.

- If the text holds several tunes, click the one you want. **All tunes** goes back to the list.
- The preview shows what comes in and what is left out. **Import** adds it in one step, and one **Undo** takes it back.
- Each voice becomes a track, with repeats and endings played out. The chord names go on the [chord track](notes.md), and the words
  into the lyrics. An empty song also takes the tempo, time signature and key.
- **Play the chords too** adds a guitar and a bass that follow the chord names.

- Grace notes `{ga}`, rolls `~`, trills `T`, mordents, turns, slides and tremolos are played as notes of the key. Click **Play the
  ornaments** to have the plain tune.
- Jumps such as `!D.C.alfine!` and `!D.S.alcoda!` are played out, with the last ending of each repeat. Only the first jump counts, and
  none in a tune whose sections have an order of their own.

Other signs, such as those for bows and staccato, and instructions for printing do not come in. A tune without a tempo plays at 120 BPM.

## Import from Guitar Pro

Choose **Other programs › Import Guitar Pro…** or drop a `.gp3`, `.gp4`, `.gp5`, `.gpx` or `.gp` file on the arrangement. Each track with
notes gets its own track, with the nearest of our instruments. Drums play the drum machine. Repeats with their endings are
written out, and jumps such as Da Capo, Dal Segno, Coda and Fine are followed. Tempo and time signature come
along as from a MIDI file, and section names become named parts of the song.

Bends, slides and vibrato become [pitch bend](notes.md), on a track whose wheel bends as far as they need. It moves all strings of a track at once, also when only
one string of a chord bends. Palm mutes and dead notes are short, ghost notes are soft, and hammer-ons overlap a little.

Trills and fast picking become single notes, and swing moves the notes to where it puts them. After a jump, what is played again
comes without its repeats, with the last ending. The status line names what does not carry over.

## Import from Ableton Live

Choose **Import › Import from Ableton…**, then **Open one set…** for a Live set (`.als`). It brings in the arrangement, the
Session View, note clips, automation, your VST3 plugins and the closest effects and instruments.
[From Ableton Live](ableton.md) explains the steps and what stays behind.

## Import a REAPER project

Import makes a new song. The one you have open stays in **Project › Songs…** in the project menu.

1. Open the project menu and choose **Other programs › Import REAPER project…**. Select one `.rpp`
   file, optionally with its recordings, or a ZIP containing the project. You can also
   drop the project and audio together or drop the folder that holds them.
2. Check the list of recordings and import notes. Use **Add recordings** or
   **Choose folder…** to supply missing files. Bloodline only looks among files you
   provide. When two files match equally well, choose the right one separately.
3. Click **Import**, or **Cancel** to go back. Missing recordings
   leave their clips out. If a file cannot be read, the preview returns so you can
   replace it or choose to skip it.

What comes along:

- Audio items with their name, volume, pan, fades, loops, playback rate and pitch, also when they play backwards or
  only a part of a file. Where two items overlap at their ends, they cross over.
- MIDI items with their notes, bend, modulation, pressure and pedal. They play on the plugin of the track. Without
  one, a track with drums gets the drum machine and any other the Synth.
- The tempo and its changes, time signatures such as 3/4 or 7/8, markers and regions.
- Folders as groups, colours, volume, pan and mute with their automation, sends, and tracks that receive them.
- VST3 plugins with their settings and automation, if you have the plugins. ReaEQ, ReaComp and the JS effect
  **delay/delay** become our closest effects.

What stays behind is in the list before you import, and later under **What the import changed…** in the project menu.
The main things are effects and envelopes of single items, stretch markers, automation items, the settings of VST2
plugins, and REAPER’s other effects such as ReaDelay. Only the chosen take and the lanes that
play come in. Render those parts to audio in REAPER first if you need their exact sound.

Projects can be up to 32 MiB. Use a regular, unencrypted ZIP with stored or
deflated files and up to 512 MiB of expanded contents. For a larger collection,
choose the project and then its audio folder.

## Import an Audacity project

Choose **Other programs › Import Audacity project…** in the project menu, or drop the project on the window. Import makes a new song. The one
you have open stays in **Songs…**.

- **Audacity 3 and 4:** choose the `.aup3` or `.aup4` file. It holds everything. Close it in Audacity first.
- **Audacity 1.3 to 2.4:** drop the `.aup` file together with the folder of the same name that ends in `_data`, or drop the folder that
  has both. If you choose only the `.aup` file, use **Choose folder…** in the preview.

The preview shows the tracks, clips and length, and names what stays behind. Tracks keep their names, volume, pan and mute. Clips keep
their places, their hidden ends, their stretch and pitch, and their volume envelopes as [level lines](arrangement.md). Labels become
named parts of the song. A stereo track whose two channels were cut in different places becomes two tracks, left and right.

Live effects, the time track, MIDI tracks and the ends of labels that mark a range do not come along. Render the effects in Audacity
first if you need them. Audio that is missing stays silent, and **What the import changed…** in the project menu says how much.

The project file itself can be very large, because only the audio in use is read, piece by piece. That audio must fit in the
memory of the browser.

## Import an AAF session

Pro Tools, Logic, Cubase, Premiere, Media Composer and others can export a session as an AAF file. Choose **Other programs › Import AAF
session…** in the project menu, or drop the file on the window. Import makes a new song. The one you have open stays in **Songs…**.

1. Export the AAF with its audio inside if the other program offers that ("embedded" or "encapsulated"), as WAV or AIFF.
   If the audio lies beside the session, drop the session and the audio files together, or use **Choose files…** in the preview.
2. The preview shows the tracks, clips, markers and length, the time of day at which the timeline begins, and what stays behind.
3. Click **Import**.

Clips keep their names, places, hidden ends, fades, crossfades and gain. Volume that moves becomes a [level line](arrangement.md) on
each clip. A line of more than 32 points is spread over several clips that touch. Pan comes along, and as [automation](automation.md)
if it moves. Mute and solo of tracks come along from Media Composer. Two mono recordings that are the sides of a stereo track
become one stereo recording, and markers become named parts of the song.

Recordings with three to eight channels are mixed to stereo. Click **Use single tracks** in the preview to get a track for each channel
instead.

An AAF file has no tempo, so the song gets 120 beats a minute, and clips lie where they were in time. The song begins at 0:
the time of day stays in **What the import changed…** in the project menu.

Not read: pictures, plugin effects, sends, clips that play at another speed, and audio in MXF files.
The curves of fades are not kept, and recordings with more than eight channels are mixed to stereo. Single channels
of such a recording come only from WAV files and audio in the session. Old OMF files cannot be opened.

## Import an Ardour session

Choose **Other programs › Import Ardour session…** in the project menu and select the folder of the session, or drop that folder on the window. It
needs the `.ardour` file and the `interchange` folder beside it. Sessions of Ardour 3 and newer open. If a folder has snapshots, the one
with the name of the folder opens. Import makes a new song. The one you have open stays in **Songs…**.

The preview lists the recordings, which of them are missing, and what stays behind. What comes along:

- Tracks and buses with their names, colours, volume, pan, mute and solo. A bus becomes a group of the tracks that only play through it,
  or a return if sends reach it.
- Automation of volume and pan that is switched on.
- Regions with their place, their start inside the file, level, level line and fades. Muted ones come in silent. Where regions lie in
  layers, you hear the top one, and the lower ones are cut where it covers them. A fade at its ends becomes a crossfade.
- A region that lets lower ones through (not opaque) goes on a second track beside the first, so you hear both. So does a muted region
  with others over or under it.
- MIDI regions with their notes and controllers, markers and ranges, the loop, tempo and meter with their changes.
- Plugins as missing plugins with their names, but without their settings. [Plugins](plugins.md) explains how to replace them.

If recordings or MIDI files are missing, add them with the buttons in the preview.

Automation of plugins and sends, VCA faders and more than two channels stay behind. Export those parts from Ardour as
audio first if you need them.

## Import an LMMS project

Choose **Other programs › Import LMMS project…** in the project menu and select one `.mmp` or `.mmpz` file, or drop it on the window.
You can bring its recordings along: select or drop them with the project, drop the folder that holds them, or a ZIP of it.

1. The preview lists the recordings that the project names, and what changes or stays behind. LMMS often names a file only by its
   place in its own sample folder. Use **Choose folder…** and pick that folder to supply all of them at once.
2. Click **Import**. It makes a new song, and the one you have open stays in **Songs…**. The list stays with the new song.

What comes along:

- Notes, sample tracks, tempo, time signature, volume, pan, and the automation of tempo, volume and pan.
- Beats and basslines. Each of their instruments becomes a track, with the notes written out as often as the beat plays.
- Channels of the mixer. A channel with several tracks becomes a group. One with a single track becomes part of that track.
- AudioFileProcessor becomes our Sampler, TripleOscillator and Kicker our Synth, and LB302 our Bass line, with settings that come near.
  Any other instrument gets the closest of ours. Expect to adjust the sounds.

Effects, arpeggios, stacked chords, controllers, slides inside notes, plugins, other automation and recordings kept inside the
project file stay behind. A project can be up to 64 MiB when unpacked and hold 200,000 notes.

## Open songs and kits of Hydrogen

Hydrogen is a free drum machine with many free kits. Drop a song (`.h2song`) or a kit (`.h2drumkit`) on the window, or press
**Ctrl+K** and choose [Import from Hydrogen…](app). The preview names the licence, if the file has one, and what changes or stays
behind. Nothing happens until you choose **Import**.

- A **kit** becomes a new track in the open song, and one undo takes it away again. Its instruments go on the pads of the
  **Drum machine**, with their level, pan, pitch and mute groups. A kit of more than 16 instruments takes more tracks.
- A **song** becomes a new song, and the one you have open stays in **Songs…**. Each pattern is a clip, in the order of the song.
  Copies of a pattern are linked, so a change to one changes them all. Swing, chances and changes of tempo come along, and human
  touch becomes the effect of that name.
- A song only names its recordings. Drop its kit or the folder with the recordings together with the song, or add them in the
  preview with **Add kit or recordings**. Missing recordings stay silent.
- If there is only one instrument, the **Sampler** plays all its layers by strength, and notes keep their pitch. A pad plays
  up to eight layers at the strengths of the file, all with the level and tuning of the loudest.

Filters, effects, further microphones, volume curves and the pitch of single notes on pads do not come along. A kit can
be up to 512 MiB when unpacked. A damaged kit, or one with a file outside its own folder, is refused.

## Open a tracker module

Choose **Other programs › Import tracker module…** in the project menu, or drop a `.mod`, `.xm`, `.it` or `.s3m` file on the window. Bloodline shows
its length, channels, samples and what cannot come along. Choose **Import** to open it as a new song.

- Every instrument that plays gets a track with its samples, loops, volumes and tuning. The volume envelopes of XM and IT become
  attack, decay, sustain and release.
- Slides, vibrato and chords of quick notes bend the notes, and moves of the volume become automation. A track has one pitch
  wheel and one fader, so where notes of the same instrument overlap, these moves are left out.
- The song plays once, up to where it would start again. The main volume begins at −6 dB, because many channels add up.
- Tremolo, moves from left to right, filters, and notes that begin inside a sample do not carry over.
  **What the import changed…** counts them.

## Import a DAWproject

Choose **Other programs › Import DAWproject…** in the project menu, or drop a `.dawproject` file (or a folder containing one) on the window. Bloodline opens a preview showing the tracks, clips, length, markers, audio status, and anything left out. Choose **Import** to open it as a new song.

The mix comes along too:

- Automation of volume, pan, mute, sends and the effects below. Bloodline has no lane for mute, so the volume goes to 0 instead.
- Groups, returns and the sends to them, and changes of tempo that slide.
- Equalisers, compressors, noise gates and limiters that the program saved in the standard form of the format. An equaliser with more than
  four bands becomes several. Bloodline's limiter has no gain of its own, and band pass and notch bands are left out.

Recordings come in where they are heard, also from clips inside clips, as Bitwig Studio saves them:

- A clip that goes round becomes one clip for each time. Clips inside more than eight others are left out.
- Stretched recordings follow the tempo of the song. Where the speed changes on the way, the clip is cut in two. A recording more than
  four times as fast or as slow as it was made keeps its own speed.
- Clips lie right also in songs that change tempo, and where the file gives their places in seconds.
- Crossfades stay crossfades: the two clips touch in the middle of them. Linked clips stay linked and change together.
- If a song has more than 10,000 clips or 200,000 notes, the tracks that fit bring theirs. The preview names the tracks that stay empty.

Tracks with notes play our Synth; choose other instruments afterwards. Other effects and plugins are left out, and the preview says how many. **Save as DAWproject** writes the same things;
curves become short straight lines, and the message at the end counts what was left out.

Audio is read one file at a time so large projects stay within memory. Damaged files are refused without changing the open song. To save a song as `.dawproject` with instrument, frozen, and stretched audio, see [Export](export.md).

## Open a Renoise song

Drop an **.xrns** file on the page or choose **Other programs › Import Renoise song…** in the project menu.
The preview lists the sample slots it found, missing recordings and devices left out. Click **Import** to
make a new song. The current song stays in **Songs**.

Patterns become editable notes in playing order. Tempo and lines per beat set their positions.
When one track uses several instruments or sample offsets, Bloodline gives each its own track.
A single sample plays in Sampler. Several samples use their key and velocity zones.
WAV and FLAC playback depends on the browser. Loops in samples play forward or back and forth.
The preview says when one only went backwards, which plays forward instead.

Check the mix after importing. Volume and pan curves are approximate. Cuts and retriggers
on note lines come across, but slides, plugin sounds and effects do not.
