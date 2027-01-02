# Export a mix, tracks or MIDI

[Your first song](README.md) · [Mixing](mixing.md) · [Finish for release](finish.md)

## Make a file to play anywhere

1. Check **M** ([mute](words.md#mute)) and **S** ([solo](words.md#solo)) on each [track](words.md#track). Soloing one track leaves the others
   out of the export.
2. Click **Export…** at the top right. In a narrow window, click the project name at the
   top left and choose **Export…**.
3. Choose what the file is for, then click **Export**. The first time, that is **For a release**: the whole song as
   a 24-bit [WAV](words.md#wav). **More** opens the range, format and quality. Bloodline remembers what you chose.
4. Check your downloads for a file with the name of your song, or **Bloodline mix.wav** if it has none.
   Play it back before closing the song.

Before you export, the window names muted tracks and clips and the tracks left out by solo.
When you have a second output, it also names tracks and groups marked **Listen first**.
Tick **Include them** to put those tracks back for this export. Mute and solo still apply.
This leaves the marks and the mix in your song alone.

You can make the same choice in **Finish for release**, in a video or listening page, and
separately for each saved song in an album.

![Use Export at the bottom of the window to download your mix.](export.png)

The whole song runs from the beginning of [bar](words.md#bar) 1 to the end of the last [clip](words.md#clip), and on until its [effects](words.md#effect) have
died away. If the volume of the main track is automated down to silence, the song ends exactly there. [**Loop**](words.md#loop) exports the loop and **Selection** the time or the clips you selected. The [metronome](words.md#metronome) stays out.
For **Loop**, turn on **Fold tail to start** to carry what still rings at the end over to the beginning, so
that the file repeats without a gap in the sound.

If the mix is too loud, Bloodline turns down the whole export to prevent [distortion](words.md#distortion) and
tells you by how much. If a file is missing, its clips will be silent. Check for warnings
even if the download succeeded. **Stop** ends an export without a file.

You can go on changing the song while a file is made. The file is the song as it was at one moment: when you clicked
**Export** or **Save**, or, if clips were still being stretched or [plugins](words.md#plugin) still at work, when they were done. This also
holds for files for other programs and for songs and tracks that you send.

For more control over loudness, choose [Finish for release…](finish.md).

## Write down the mix

Choose **Finish and share** › [Mix as a sheet…](app) in the project menu. Tick the tracks to include, then print the
sheet or save it as a page or plain text. Each line gives the volume, position, clips and sends. Effects follow in order
with the settings you changed. The sheet marks missing recordings and plugins and leaves out recording names and folders.

For a loudness reading, open **LUFS**, click **Measure the song** and leave that panel open while you make the sheet.
The tempo, length and loudness describe the whole mix even when you choose just a few tracks.

## Credits

Open the project menu and choose **Finish and share › Credits…**. Everything there is optional.

- **Add the tracks** makes a row for each track that plays, so you only fill in who played it. Tick what else each person did.
  **Share %** is a part of the writing. Bloodline says when the shares do not add up to 100.
- **Add the recordings in use** lists the [samples](words.md#sample), with room for their licence.
- **Copy as text**, **Print…** and **Save as CSV** make a credit sheet. Rows without a name stay off it.

**Close** keeps what you typed, and Undo takes it back. Names you typed are offered again in this browser until you choose
**Forget the names typed on this computer**.

Files you export carry the artist, those who wrote as composer, and the ISRC. The ISRC belongs to the whole recording, so a loop, a part or a
video goes without it. [A page to listen…](app) leaves the credits out unless you tick them. **Save a copy** and a song
shared as a file keep them, as the copy may be your only one: untick **Keep the credits** before you hand it on. Sent tracks and templates
never hold them. A backup of all songs and the copies in a folder you chose do.

## Finer sound

Distortion, [limiters](words.md#limiter) and [synths](words.md#synthesiser) make overtones that are too high for the song's [sample rate](words.md#sample-rate). Some of them come back as harsh tones that
don't belong to the notes. Turn on **Finer: takes longer** in the export, or search the commands for **Export in finer quality…**, to
have the whole song calculated at twice the rate and then brought down. You hear it most on hard distortion and bright, high synths.
A song without them sounds the same.

- Beside the button you read how long the export will take both ways. Bloodline finds out by calculating two seconds of your song.
- The file is as long and as large as without it, and has the sample rate you chose.
- [Frozen](words.md#freeze) tracks and the sound of plugins are taken as they are. The dialog names those tracks. To make a frozen track finer, unfreeze it first.
- It works for **Whole mix**. **Every track on its own** and **DAWproject** don't have it, and neither does a song at more than 96 kHz.

## Podcasts and audiobooks

Choose [New from template…](app), then **Podcast**. Record the host and guest on their own tracks. Each has
an equaliser, [compressor](words.md#compressor) and de-esser. Drop a recording on **Music**. The voices turn the music down as they speak.

Press **Shift+M** at the start of each chapter and name it. Export the **Whole mix** of the whole song.
Click **For speech…** to choose the level that podcasts want. There you also enter the author as **Artist**, set the episode number
and add a picture, which goes only into files of this song.
**Copy chapter times** puts the list on the clipboard or downloads **Chapters.txt** if copying is blocked.

The chapters travel with MP3, WAV, FLAC, Ogg Opus and M4A files. M4A holds the first 255. Some players ignore chapters.
For speech loudness, see [Finish a mix](finish.md).

## Each part of the song

[Name the parts of the song](song-parts.md) first, then choose **Each part** as the range. You get one ZIP with a file for each
part, such as **01 Intro** and **02 Verse**. What plays before the first named part becomes **Start**.

- **Cut without a gap** ends each file exactly where the next begins. Played one after the other, they are the whole song.
- **Let it ring** plays each part alone and lets its effects die away.

If a part would be too loud, all are turned down by the same amount.

## Versions for singers and videos

Choose **Versions…** in Export to get several versions of the finished song in one ZIP.

| Version | What it leaves out |
| --- | --- |
| **Complete** | Nothing |
| **Instrumental** | All voices |
| **Voices only** | Everything else |
| **Without the lead voice** | The lead voice. The backing voices stay |
| **One part of the song** | All before and after one [named part](song-parts.md) |
| **Sing-along video** | The voices. The words are on the screen |

1. Tick what you want.
2. Check which tracks are voices. Bloodline guesses from their sound and their names. Choose **Music**, **Lead voice** or
   **Backing** where it is wrong.
3. Click **Export versions**. **Format and details…** leads back to the format, the quality and the title.

All versions go through the same effects of **Main** and are turned down by the same amount, so they are as loud as in the song. All
but the single part start together and are equally long. The files are called **Title (Instrumental)** and so on. The mutes of
your song stay as they were, also if you click **Stop**. A track that you muted yourself stays out of every version.
If a track is on solo, every version has only what is on solo, and the panel names it.

The **Sing-along video** needs [words with times](lyrics.md). It shows the line that is sung and the next one on a dark
background, as an MP4 with **AAC**, or with **MP3** if your browser cannot make AAC. Some browsers cannot make a video. You then get the
other versions and a message.

## An MP3 to send

Choose **MP3** as the format. Every browser can make one, and nearly everything plays it.

- **192 kbps** is a good start for music and **128 kbps** for speech. **320 kbps** is the most an MP3 can have.
- It is written at 44.1 or 48 kHz. Any other rate becomes 48 kHz.
- The file says how long the music is, so a loop or the songs of an album follow each other without a gap in players that read this.
- Every MP3 leaves something out. Keep a WAV or FLAC of your mix for later work.

## Several formats at once

Choose the main format, then add others beside **Also as**. All come from one mix and arrive in one ZIP.
If you need only one format, leave **Also as** off and you get a plain file.

## A set for Ableton Live 12

Choose **Ableton Live…** in Export. Unzip the whole download and keep the `Samples/Imported` folder beside the `.als` file.
The set contains the [arrangement](words.md#arrangement), notes, recordings, groups, returns, mix levels, volume, [pan](words.md#pan) and [send](words.md#send) [automation](words.md#automation),
[tempo](words.md#tempo) and [time signature](words.md#time-signature) changes, and named parts. A track with both notes and recordings becomes two tracks.

**Also as sound** adds a muted recording for each track with notes. To hear it, mute its original and turn the recording on.
Otherwise choose instruments in Live. Bloodline leaves out devices, plugins, their automation, and [launcher](words.md#launcher) cells.
What single notes do goes along: bend, slide (their brightness here) and pressure. The wheel's modulation and pressure become [envelopes](words.md#envelope)
inside the clips. Bends of the wheel are written into the single notes, because only the instrument in Live says how far a wheel goes; they need an instrument
that bends single notes by 48 [semitones](words.md#semitone), as Live's do unless you change it. Curves become straight lines between points. If a recording is missing, restore it before exporting.

Check the mix in Live. The set leaves out clip level lines and [crossfades](words.md#crossfade), so a clip you turned down with its
level line may play louder. Volume and pan automation lanes carry over, but motions you set with
**Move by itself** do not.

Several instruments [on the same notes](instruments.md) become one track each, in a group, with the notes that each of them plays.

If you [transposed](words.md#transpose) a recording with **Follow tempo** off, check its timing in Live. When the tempo changes
during the clip, sounds within it may drift. To keep the original timing, choose **Every track on its own**
for a ZIP of WAV files.

This experimental export has not been tried in Live. Keep your original song.

## A video with your music

If the song [has a video](files.md), turn on **With the video**. You get one file with the finished music under the picture.

- The picture is copied as it is, so it loses nothing and the export is quick. The old sound of the video is left out. To keep it,
  use **Sound on a track** in the window of the video and mix it with the rest.
- For an MP4 or MOV in H.264, H.265, AV1 or VP9, **AAC** gives an MP4, which plays almost everywhere. **Uncompressed** gives a MOV for further editing,
  which Firefox plays without its sound. Some browsers, such as Firefox on some systems, cannot make AAC and offer **MP3** in its place, also as an MP4.
- **Whole song** keeps the picture to its end, even if the music stops earlier. **Loop** and **Selection** start and end the
  picture with the sound. If the music is longer, most players keep showing the last picture.
- A WebM recording in VP8, VP9 or AV1 stays a WebM. Its new sound is **Opus**. If the browser cannot make Opus,
  use another browser for the export. The video window hides while the export dialog is open and returns when you close it.

## A video of the song to post

YouTube, Instagram and the like want a picture that moves. Open [Video for posting…](app), also in the **Export** dialog.

1. Choose **Wide**, **Square** or **Tall**, and a background colour or a **Picture…**. A picture is made a little darker, so that
   the words can be read.
2. Type the title and the artist, and choose what moves: the wave of the song, bars of the spectrum, a turning ring or nothing.
3. **With the lyrics** shows the present line large and the next one smaller. It needs [lyrics with times](lyrics.md).
4. The preview shows the picture at the start marker, or at the playhead while the song plays. Close the panel to look at another place.
5. Click **Make video** once the sound is mixed. **Stop** ends it without a file.

You get the whole song at 30 pictures per second, 1920 × 1080, 1080 × 1080 or 1080 × 1920. The panel says beforehand whether it will be:

- **An MP4** with H.264 and AAC, which every site takes. Chrome, Edge and Safari can make it on Windows and on a Mac.
- **A WebM**, where the browser cannot make one of these, such as on Linux. YouTube takes it. Instagram wants an MP4.

The song may go on playing meanwhile.

## Files that know their place in the song

WAV and AIFF files say where they belong, so nobody has to line them up by hand in a film editor or another studio.

| Format | What it says |
| --- | --- |
| WAV | Where the file begins in the song, the tempo if it does not change, and the [named parts](song-parts.md) as markers |
| AIFF | The named parts as markers |

With the range **Loop**, both also hold the ends of the loop and the root of the key under **Details…**.

- This also works for **Each part** and **Every track on its own**. The sound itself stays exactly the same.
- In the other program, look for a command that places a file by its time stamp, often called "original time" or "BWF".
- If a player or a [sampler](words.md#sampler) dislikes such a file, turn off **Place in the song** and export again.
- An AIFF file holds up to 4 GB. A longer WAV file becomes an RF64 file, which most studio programs open. It needs much free
  memory, and a ZIP holds only 4 GB.

To bring such files back, see [Files and formats](files.md).

## Details for shops and players

Click **Details…** to say what the files are. You can fill in the title, artist, album, track number, composer, lyricist, year, genre,
language, copyright line and ISRC, and whether the song is explicit. Music players and most DAWs show some of this, and shops ask for it.

- They are kept with the song, and undo takes them back. The next song starts with the last artist and album that you typed.
- An empty artist, composer or ISRC is filled in from **Credits…**.
- The **Key**, the **Episode** and the cover picture are not kept in the song. A large picture is made smaller for the files, and it stays until
  you close or reload the page.
- An **ISRC** has 12 characters: two letters, three letters or digits, and seven digits. Your distributor or the ISRC agency of your country
  gives you one. Bloodline checks only its form, and never makes one up.
- The ISRC goes only into a file of the whole song. Loops, single parts, videos and versions such as an instrumental are recordings of their own.
- If the song has [lyrics](lyrics.md), turn on **Words in the file** to put them into an MP3 or a FLAC. It is off for every song you open.
- The tempo is written by itself if it doesn't change during the song.

| Format | What it keeps |
| --- | --- |
| MP3, FLAC | Everything |
| WAV, AIFF | Everything but the lyrics. Older programs do not show the ISRC and **Explicit** of a WAV |
| Opus, M4A | Everything but the lyrics |

A line in the window says what the formats you chose leave out. **Copy as text** puts the details on the clipboard for the form of a
distributor, with the length, tempo and key of the song. The length ends with the last clip, without what still rings.

This works for the whole mix, not for **Every track on its own**.

## Every track on its own

Choose **Every track on its own** to mix the song in another program or to work on it with someone else.
You get one ZIP with a file for each track you can hear, in any format of the whole mix. Choose WAV or FLAC for more work on
the tracks, and **MP3** for a small download to listen to or play along with. All files start together and are equally long:
place them all at the same position.

- Each track has its instrument, effects, automation, level and pan, and what the effects of its groups do to it.
- A return, such as a [reverb](words.md#reverb) that several tracks share, gets a file of its own. A return that takes the whole sound of a
  track or group, as the chains of an imported rack do, is in the files of its tracks instead.
- Played together, the files are your mix before the volume and effects of **Main**. That isn't exact if a group
  or chain of several tracks has an effect such as a compressor, which works on all of them together. The dialog and
  the text file in the ZIP tell you which groups.
- A track that ducks another through a [sidechain](words.md#sidechain) does so in the files too, without being heard there.
- A plugin on a group is only in the file of that group, so turn on **Groups too** to get it.
- **Without effects** gives you the plain tracks and leaves the returns out. Plugins stay in, and so do the effects
  of frozen tracks.
- **Groups too** adds a file for each group, in a folder. It repeats what is in the track files, so use one or the other.

If a file would be too loud, all are turned down by the same amount. Choose WAV or AIFF with **32-bit float** to avoid that. A ZIP
holds up to 4 GB.

To keep editable tracks together, [send a tracks file](sharing.md). To keep the entire
project, [save a copy](storage.md).

## A click for the band

Give the drummer or a singer the click of the song. It follows every change of tempo and time signature.

1. [Name the parts of the song](song-parts.md), such as **Verse** and [**Chorus**](words.md#chorus).
2. Click **Export…** and then **Click for the band…**, or open the project menu and choose **Save and send › Click for the band…**.
3. Choose what to make, then click **Make the click**.

| Choice | What you get |
| --- | --- |
| **A file** | Only the click, in [mono](words.md#mono) |
| **Click left, song right** | One [stereo](words.md#stereo) file with the click on the left and the whole song, in mono, on the right |
| **A track in the song** | A new, muted track. No exported mix has it, even with the sound turned on |

To hear the track, turn off its **M** (mute). If you change the tempo or the parts, make it again: the new click takes the place
of the old one. Your own clips on that track stay, and mixes have them; the new click then gets a new track.

If your clips share a track with the click and that track is frozen or has a plugin, the click is in the mix too, and the export says so.
Move the click to a track of its own.

The voice says the name of a part one bar before it begins, then goes on counting: “verse, two, three, four”. It knows intro, verse,
chorus, bridge, break, solo and end, also in names such as **Verse 2**. Before any other part you hear two tones. If you prefer
tones for everything, choose **Tones**.

A file begins with the [**Count-in**](words.md#count-in), so the song starts one or two bars into it. The panel tells you after how many seconds.
The click has the sound of the metronome. Right-click the metronome to change it.

The voice is calculated and sounds like a machine. Listen to the file before the concert.

## Give loops away as a pack

Make a pack for other people, or for a sampler with pads: one ZIP with a WAV file for each loop.

1. Right-click a clip and choose **Notes › Pack of loops…**, or open the project menu and choose **Save and send › Pack of loops…**.
2. Choose **Clips**, **Launcher** or **Named parts**, and click **In** beside what should stay out. If you selected clips first,
   only those are in. A clip that repeats an earlier one on its track is listed once.
3. Choose how the loops sound and what the files are called. The example shows the first name while you type.
4. Fill in **Made by** and **Others may**. Both go into a text file in the ZIP.
5. Click **Make the pack**.

- Every file is exactly as long as its bars. A clip that ends early is filled with silence up to the end of the bar, or of the [beat](words.md#beat) if it is
  shorter than a bar. A launcher clip that repeats keeps its own length.
- **Tails into the beginning** lets an echo or a reverb go on where the loop starts again. **Cut tails** ends it with the bar.
- **Dry** leaves out the effects. The instrument stays. Clips and launcher clips come at full level, and named parts as in the mix.
- `{name}`, `{tempo}`, `{key}` and `{number}` in the file names are filled in for each loop. The key is the one you gave
  [the song](notes.md); drums have none. Equal names get a number.
- **By kind** makes the folders Drums, Instruments, Recordings and Parts.
- **MIDI too** puts the notes of a loop beside it.
- The files also hold the tempo, the key and the ends of the loop, which many samplers read.

A loop that is too loud for its file is turned down. A loop with a plugin stays out, and Bloodline
names it: bounce the clip first to take it along.

## Convert files at once

Turn a pile of sound files into another format without opening them in a song.

1. Open the project menu and choose **Import › Convert files…**.
2. Click **Choose files…** or drop files or a folder on the window. The list shows the new name, length, rate, bits, channels and loudness of
   each file. **Page Up** and **Page Down** scroll it.
3. Choose the format and what else should change from the lists above the table. Below it stands about how large the new files are together. **Keep** and **As it is** leave the rate and the channels alone.
   MP3 and AAC files have 44.1 or 48 kHz: with **Keep** every other rate becomes 48 kHz. Opus files always have 48 kHz. The other formats
   keep rates from 8 to 192 kHz. A file below or above that gets the nearest of the two.
4. Choose where the new files go, then click **Convert**. **Stop** ends the work and keeps the files that are finished, also
   in a ZIP.

- **Loudness** makes all files equally loud, measured in [LUFS](words.md#lufs) as streaming services do. **Peaks to** is a limit that no file passes. A file is
  only turned up or down, so one with high [peaks](words.md#peak) can stay quieter. The list then says **held by its peaks**.
- **Hold the peaks** brings such files to their loudness with the limiter of [Finish for release](finish.md): only the loudest moments are
  turned down. The list says by how much. Files with enough room stay untouched by it. Very high peaks can still keep a file from a loud goal.
- **Cut silence** removes what is quieter than you choose at both ends. **Fades** softens both ends.
- `{number}` and `{name}` in the file names are filled in for each file. Files that ask for the same name are marked in the list and get a number.
- **Into a folder…** is there if the browser can write into folders, as Chrome and Edge can. A file that is already in the folder is never replaced.
- Title, artist, album, year, track number, tempo, key and most cover pictures stay. A loop, its root note and markers stay in WAV and AIFF.
  Further loops stay only from one WAV file to another.
- The list names what a new file has lost: markers, loops, chapters, a cue sheet, pictures, or channels. Sound with more than two channels becomes stereo.

Your own files are only read, and the open song stays as it is. A file that cannot be read says why in its row, and the others go on.

## Take notes to another program

Choose **Export MIDI** in the group for what you want to keep.

| Open this menu | What you get |
| --- | --- |
| Project name › **Save and send** | **Bloodline song.mid** with the song's note parts |
| Arrow by a track with notes › **Export** | **Bloodline track.mid** with one track at its place in the song |
| Right-click selected note clips › **Notes** | **Bloodline clips.mid** with the selection starting at the beginning of the file |

For printed notes, [save them as sheet music](sheet-music.md) instead.

[MIDI](words.md#midi) carries notes, their timing and how hard they play. It includes the tempo and meter, and
the file of the whole song has the [lyrics](lyrics.md) that have a time.
It does not contain recordings, instrument sounds or effects. Muting a track does not
remove its notes from a MIDI export. Drum tracks use channel 10. With many parts,
tracks can share a channel and overlapping notes of the same [pitch](words.md#pitch) may be shortened.

## Save as DAWproject

Choose **DAWproject** in the export dialog to save a `.dawproject` archive that Bitwig Studio, Studio One, and Cubase can open. It includes tracks, groups, returns, sends, automation, equalisers, compressors, [gates](words.md#gate), limiters, audio and note clips, tempo and time signature changes, and markers.

- Tick **Also as sound** to render each instrument track to a 32-bit float recording that sits beside its notes on a second, muted track. Tick **Replace notes** to put that recording in place of the notes instead.
- The recording goes on until its effects have died away. The second track has the same automation of volume, pan and sends.
- [Muted clips](arrangement.md) are switched off in the file, with their sound or notes.
- Frozen tracks use their frozen sound. Clips that follow the tempo or change pitch are written as they sound.
- Crossfades keep their place and length. DAWproject has no curves for fades, so if you chose another curve for one, the message names it.
- Linked clips stay linked when they use the same recording. Copies stretched or shifted in pitch the same way share
  one recording unless they need different lengths, for example at a crossfade.
- DAWproject has no effects side by side, so a track with a **Split** goes along as sound: a second track plays its recording, and the
  track itself is beside it, muted. A Split on a group, a return or **Main** stays out, and the message names it.
- Bloodline writes one track at a time with progress, so large songs stay within memory. Click **Stop** to cancel.
- Anything that cannot be taken along (such as controls set with **Move by itself**, missing recordings, outdated frozen tracks, or unrendered instruments) is named in the message when the export finishes.

## Save as an AAF session

Pro Tools, Media Composer, DaVinci Resolve and other film and studio programs open AAF files.

1. Open the project menu and choose **Save and send › AAF session…**, or search the commands for **Save as AAF session…**.
2. Choose whether tracks with effects become finished sound, then click **Save**.
3. Open the `.aaf` file in the other program. The audio is inside, so there is nothing to keep beside it.

It holds the audio tracks with their names, volume and pan, volume that moves, the clips with their names, places, fades, crossfades,
[gain](words.md#gain) and level lines, and the parts of the song as markers. Clips stay on the exact frame. Each recording comes along whole, so you
can pull the ends of a clip out again.

An AAF file knows neither notes nor Bloodline's effects. Tracks with an instrument and frozen tracks always become one long clip of
finished sound, and so do clips that follow the tempo or play at another pitch, one by one. The window says what becomes sound and
what stays behind, such as sends, groups, mute and solo. Several instruments [on the same notes](instruments.md) become one track each,
and a muted one among them stays silent. Turn **Tracks with effects** off to keep the clips of such a track, without
its effects. Muted tracks come along and are heard in the other program; turn **Muted tracks** off to leave them out.

[Muted clips](arrangement.md) are written as Media Composer does it: a gap, with the clip kept beside it. A program that does not know this shows
only the gap.

Fades become straight lines. AAF has no tempo, so set the tempo in the other program by hand if you need its [grid](words.md#grid). A file holds up
to 2 GB of audio.

Bloodline opens these files again and finds the same clips. It has not been tried with Pro Tools, Media Composer or Resolve yet, so
open the file there once before you rely on it. If it does not work, export the [stems](words.md#stem) instead.

## Save as a REAPER project

1. Open the project menu and choose **Save and send › REAPER project…**, or search the commands for **Save as REAPER project…**.
2. Choose what to save as audio too, then click **Save**.
3. Unpack the ZIP and open the `.rpp` file. Keep the folder `Media` beside it: the recordings are in there.

It holds tracks, groups, colours, volume, pan, mute, solo and sends, and the automation of volume, pan and sends. Audio clips keep
their fades, level, speed and pitch. Notes, tempo and time signature changes come along too, and named parts become regions.

Instruments and effects cannot move to another program, so their tracks can be saved as they sound here:

- **Instrument tracks** adds the audio of every track with notes. This is on at first.
- **Tracks with effects** does the same for audio tracks with effects.

The rendered audio is on the track. What it is made from is on a muted track below with **(original)** after its name, so you can
still change the notes there. Several instruments [on the same notes](instruments.md) become one track each, in a folder, with the
notes that each of them plays.

The window lists what stays behind, such as effects, launcher clips and macros. The effects on groups, returns and **Main** are never
rendered: choose **Every track on its own** in the export dialog if you want them. The notes of the REAPER project have the same
list. A missing recording is left out, and the message at the end names it.

REAPER spreads a panned track differently, so a mix can sound a little louder or quieter there. Check the levels before you go on.
