# Open songs from other programs

[First song and guide index](README.md) · [Files and formats](files.md) · [From Ableton Live](ableton.md) · [Export](export.md)

## Drop a loop

Drop a WAV loop with an ACID tag or an Apple Loop in AIFF or a CAF file the browser can play.
It follows the song tempo straight away. A one-shot plays at its own speed. The line at the bottom
shows the tempo from the file and its key when known. Some loops give only the root note.

If the tempo measured from the sound differs by more than 3%, select the clip and choose **Use measured**
to try that tempo, or close the offer to keep the file tempo. WAV loops and loop packs exported from
Bloodline carry the ACID tempo too.

## Long recordings

With local storage available, Bloodline reads WAV, AIFF and FLAC recordings longer than five minutes
in pieces. It can also do this for MP3 and ordinary single-track AAC-LC files in M4A when the
browser supports their WebCodecs decoder. Leave enough storage for the decoded audio. An hour
of stereo at 48 kHz needs about 1.4 GB.

If the browser needs to decode a file all at once, Bloodline estimates the memory needed for
stereo audio when it can read the duration. If memory is tight, convert the recording to FLAC first.

## Import MIDI

Choose **Import › Import MIDI** or drop a `.mid`, `.midi` or `.kar` file on the [arrangement](words.md#arrangement). Each part
with notes gets its own [track](words.md#track). Open a [clip](words.md#clip) to [edit its notes](notes.md).
A song without clips takes over the [tempo](words.md#tempo) and [time signature](words.md#time-signature) of the file, with all their changes.
In a song with clips, the new notes follow your tempo.

Each part gets the instrument of ours that is nearest to the one the file names, and a track
without a name is called after it. Channel 10 plays the drum machine, where notes without a
matching pad can be silent. A part without an instrument in the file starts with a [synth](words.md#synthesiser). If the
instrument changes within a track, the notes from there get a track of their own.

For MIDI files, sheet music and Guitar Pro songs, Bloodline checks the lowest and highest notes of each part.
If a flute part goes below the range of the concert flute, for example, the whole part plays on another sound.
Bloodline downloads the instruments of blood-sound once. If it cannot get them, it uses built-in sounds
and tells you in the status bar. Import again when you are online to get the other sounds.
When the parts bring your song to 16 tracks or more, Bloodline uses lighter built-in sounds to keep up with playback.

Volume and [pan](words.md#pan) set the [mixer](words.md#mixer), and become [automation](automation.md) where they move. The sustain
pedal, modulation, pressure (aftertouch) and [pitch](words.md#pitch) bends carry over. A file can say how far the pitch wheel bends, up to 24 [semitones](words.md#semitone);
the track then [bends as far](playing.md), and an exported file says it too. Markers become named parts of
the song, and words become its [lyrics](lyrics.md) with their times. Other controllers do not
carry over. Files in the MPE form, where each note bends on its own, come in as one part with the bends on their notes, and
tracks with such notes are exported that way. A song holds up to 200,000 notes.

If you use a [SoundFont](words.md#soundfont) (`.sf2` or `.sf3`), its panel opens after the import. Choose the file if it is not
open, then **Use it for all parts of your MIDI file**. You can also do that later: [open the
file](soundfonts.md) and the same line is on top of its sounds.
Check the status line for anything left out.

## Import sheet music

Scores of MuseScore 1 to 4 open as they are. Sibelius, Finale and Dorico save MusicXML. Choose **Import › Import sheet
music…**, or drop a `.mscz`, `.mscx`, `.musicxml`, `.mxl` or `.xml` file on the arrangement. A preview shows the parts, the [bars](words.md#bar) and the tempo, and what is left out. Then
click **Import**, or **Cancel** to leave the song as it is.

- Each part gets its own track, with its name and the instrument of ours that suits it. Drum parts play the drum machine.
- [Chord](words.md#chord) symbols go to the chord line of the song, with their bass notes. If the song has chords in that place, those stay.
  A chord with more notes than ours have, such as a thirteenth, comes in as the nearest simpler one.
- Repeats, endings and jumps such as D.C. al Fine or Dal Segno al Coda are played out, also when they stand only as words in
  English or Italian. After a jump, repeats are played once. A jump to a sign that is missing ends the piece.
- Ties and triplets keep their time, and instruments such as a clarinet sound at the pitch you hear. Marks such as
  **p** and **ff** set how loud the notes are, and crescendos and diminuendos lead from one to the next. Pedal marks hold the notes.
- Grace notes, trills, mordents, turns, tremolos and slides become notes, as fast as a player would play them at this tempo. They
  take their time from their own note, so the [beat](words.md#beat) stays. A tremolo between two chords plays them in turn, and a slide to nowhere
  falls off at the end of its note. **Play the ornaments** in the preview turns them off.
- Arpeggios are rolled. At a fermata the tempo halves, so that the note lasts longer
  and the bars stay in place.
- A pickup bar takes the end of the first bar, so that the bars after it are where the song has its bar lines.
- A song without clips takes over the tempo, the time signature and the key. Rehearsal marks become named parts of the song, and
  lyrics go to the notes beside the song.

Scores from before MuseScore 1 must first be saved again in a newer MuseScore. A change of instrument within a part, and a sign that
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
- Each voice becomes a track, with repeats and endings played out. The chord names go on the [chord track](chords.md), and the words
  into the lyrics. An empty song also takes the tempo, time signature and key.
- **Play the chords too** adds a guitar and a bass that follow the chord names.

- Grace notes `{ga}`, rolls `~`, trills `T`, mordents, turns, slides and tremolos are played as notes of the key. Click **Play the
  ornaments** to have the plain tune. Grace notes before a rest are left out.
- Jumps such as `!D.C.alfine!` and `!D.S.alcoda!` are played out, with the last ending of each repeat. A second jump on the way is followed too,
  but none in a tune whose sections have an order of their own.

Other signs, such as those for bows and staccato, and instructions for printing do not come in. A tune without a tempo plays at 120 [BPM](words.md#bpm).
A tempo that is only a number, such as `Q:60`, counts quarter notes, or the beat of 6/8 and its like. A voice with `%%MIDI channel 10`
plays the drum machine.

## Import from Ableton Live

Choose **Import › Import from Ableton…**, then **Open one set…** for a Live set (`.als`). It brings in the arrangement, the
Session View, note clips, [automation](words.md#automation), your VST3 [plugins](words.md#plugin) and the closest [effects](words.md#effect) and instruments.
[From Ableton Live](ableton.md) explains the steps and what stays behind.

## Import from Guitar Pro

Choose **Other programs › Import Guitar Pro…** or drop a `.gp3`, `.gp4`, `.gp5`, `.gpx` or `.gp` file on the arrangement. Each track with
notes gets its own track, with the nearest of our instruments. Drums play the drum machine. Repeats with their endings are
written out, and jumps such as Da Capo, Dal Segno, Coda and Fine are followed. Tempo and time signature come
along as from a [MIDI](words.md#midi) file, and section names become named parts of the song.

Bends, slides and vibrato become [pitch bend](notes.md), on a track whose wheel bends as far as they need. It moves all strings of a track at once, also when only
one string of a chord bends. Palm [mutes](words.md#mute) and dead notes are short, ghost notes are soft, and hammer-ons overlap a little.

Strummed chords and rasgueado are rolled, once for each chord. Turns, trills and fast picking become single notes, and [swing](words.md#swing) moves the notes to where it puts them. After a jump, what is played again
comes without its repeats, with the last ending. The status line names what does not carry over.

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

- Audio items with their name, volume, pan, fades, [loops](words.md#loop), playback rate and pitch, also when they play backwards or
  only a part of a file. Where two items overlap at their ends, they cross over.
- MIDI items with their notes, bend, modulation, pressure and pedal. Bends keep their range of up to 24 semitones, if the item says
  how far they go; without a word it is two. Notes with a channel each (MPE) keep their own bends, slide and pressure. If
  such notes come without a word about MPE and how far they bend, 48 semitones is a guess. The list says so, and **Bend by 2 semitones** below
  it changes that before you import. They play on the plugin of the track. Without
  one, a track with drums gets the drum machine and any other the Synth.
- The tempo and its changes, time signatures such as 3/4 or 7/8, markers and regions.
- Folders as groups, colours, volume, pan and mute with their automation, [sends](words.md#send), and tracks that receive them.
- VST3 plugins with their settings and automation, if you have the plugins. ReaEQ, ReaComp and the JS effect
  **delay/delay** become our closest effects.

What stays behind is in the list before you import, and later under **Project › What the import changed…** in the project menu.
The main things are effects and [envelopes](words.md#envelope) of single items, stretch markers, automation items, the settings of VST2
plugins, and REAPER’s other effects such as ReaDelay. Only the chosen take and the lanes that
play come in. Render those parts to audio in REAPER first if you need their exact sound.

Projects can be up to 32 MiB. Use a regular, unencrypted ZIP with stored or
deflated files and up to 512 MiB of expanded contents. For a larger collection,
choose the project and then its audio folder.

## Import a DAWproject

Choose **Other programs › Import DAWproject…** in the project menu, or drop a `.dawproject` file (or a folder containing one) on the window. Bloodline opens a preview showing the tracks, clips, length, markers, audio status, and anything left out. Choose **Import** to open it as a new song.

The mix comes along too:

- Automation of volume, pan, mute, sends and the effects below. Bloodline has no lane for mute, so the volume goes to 0 instead.
- Groups, returns and the sends to them, and changes of tempo that slide.
- Equalisers, [compressors](words.md#compressor), noise [gates](words.md#gate) and [limiters](words.md#limiter) that the program saved in the standard form of the format. An equaliser with more than
  four bands becomes several. Bloodline's limiter has no [gain](words.md#gain) of its own, and band pass and notch bands are left out.

Recordings come in where they are heard, also from clips inside clips, as Bitwig Studio saves them:

- A clip that goes round becomes one clip for each time. Clips inside more than eight others are left out.
- Stretched recordings follow the tempo of the song. Where the speed changes on the way, the clip is cut in two. A recording more than
  four times as fast or as slow as it was made keeps its own speed.
- Clips lie right also in songs that change tempo, and where the file gives their places in seconds.
- [Crossfades](words.md#crossfade) stay crossfades: the two clips touch in the middle of them. Linked clips stay linked and change together.
- Clips that are switched off come in muted. Select one and press **Alt+M** to hear it. One that lies over a clip you hear is left out.
- If a song has more than 10,000 clips or 200,000 notes, the tracks that fit bring theirs. The preview names the tracks that stay empty.
  If a track alone fills the song, its first 10,000 clips stay and the preview tells you how many more there were.

Tracks with notes play our Synth; choose other instruments afterwards. Other effects and plugins are left out, and the preview says how many. **Save as DAWproject** writes the same things;
curves become short straight lines, and the message at the end counts what was left out.

Audio is read one file at a time so large projects stay within memory. Damaged files are refused without changing the open song. To save a song as `.dawproject` with instrument, [frozen](words.md#freeze), and stretched audio, see [Export](export.md).

## Import an AAF session

Pro Tools, Logic, Cubase, Premiere, Media Composer and others can export a session as an AAF file. Choose **Other programs › Import AAF
session…** in the project menu, or drop the file on the window. Import makes a new song. The one you have open stays in **Songs…**.

1. Export the AAF with its audio inside if the other program offers that ("embedded" or "encapsulated"), as [WAV](words.md#wav) or AIFF.
   If the audio lies beside the session, drop the session and the audio files together, or use **Choose files…** in the preview.
2. The preview shows the tracks, clips, markers and length, the time of day at which the timeline begins, and what stays behind.
3. Click **Import**.

Clips keep their names, places, hidden ends, fades, crossfades and gain. Volume that moves becomes a [level line](arrangement.md) on
each clip. A line of more than 32 points is spread over several clips that touch. Pan comes along, and as [automation](automation.md)
if it moves. Mute and [solo](words.md#solo) of tracks come along from Media Composer. Two [mono](words.md#mono) recordings that are the sides of a [stereo](words.md#stereo) track
become one stereo recording, and markers become named parts of the song. Muted clips come in muted: select one and press **Alt+M** to hear it.

Recordings with three to eight channels are mixed to stereo. Click **Use single tracks** in the preview to get a track for each channel
instead.

An AAF file has no tempo, so the song gets 120 beats a minute, and clips lie where they were in time. The song begins at 0:
the time of day stays in **Project › What the import changed…** in the project menu.

Not read: pictures, plugin effects, sends, clips that play at another speed, and audio in MXF files.
The curves of fades are not kept, and recordings with more than eight channels are mixed to stereo. Single channels
of such a recording come from WAV and AIFF files and audio in the session, not from packed audio. Two mono tracks that are the same
but for their channel, with names that end in L and R (`Choir.L` and `Choir.R`), become one stereo track. Old OMF files cannot be opened.

## Import an Ardour session

Choose **Other programs › Import Ardour session…** in the project menu and select the folder of the session, or drop that folder on the window. It
needs the `.ardour` file and the `interchange` folder beside it. Sessions of Ardour 3 and newer open. If a folder has snapshots, the one
with the name of the folder opens. Import makes a new song. The one you have open stays in **Songs…**.

The preview lists the recordings, which of them are missing, and what stays behind. What comes along:

- Tracks and [buses](words.md#bus) with their names, colours, volume, pan, mute and solo. A bus becomes a group of the tracks that only play through it,
  or a return if sends reach it.
- Automation of volume and pan that is switched on. Lines that Ardour bends stay bent, with points between where one bend cannot follow.
  The preview names lines that are still more than 1 [dB](words.md#db) off.
- Two mono tracks with the same regions and settings, no plugins, and names that end in L and R or .L and .R become one stereo track.
- Regions with their place, their start inside the file, level, level line and fades. Muted ones come in muted. Where regions lie in
  layers, you hear the top one, and the lower ones are cut where it covers them. A fade at its ends becomes a crossfade.
- A region that lets lower ones through (not opaque) goes on a second track beside the first, so you hear both. So does a muted region
  with others over or under it.
- Combined regions, as the parts they were made of. A fade that goes over several parts stays behind.
- MIDI regions with their notes and controllers, markers and ranges, the loop, tempo and meter with their changes.
- Plugins as missing plugins with their names, but without their settings. [Plugins](plugins.md) explains how to replace them.

If recordings or MIDI files are missing, add them with the buttons in the preview.

Automation of plugins and sends, VCA [faders](words.md#fader) and more than two channels stay behind. Export those parts from Ardour as
audio first if you need them.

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
first if you need them. Audio that is missing stays silent, and **Project › What the import changed…** in the project menu says how much.

The project file itself can be very large, because only the audio in use is read, piece by piece. That audio must fit in the
memory of the browser.

## Import an LMMS project

Choose **Other programs › Import LMMS project…** in the project menu and select one `.mmp` or `.mmpz` file, or drop it on the window.
You can bring its recordings along: select or drop them with the project, drop the folder that holds them, or a ZIP of it.

1. The preview lists the recordings that the project names, and what changes or stays behind. LMMS often names a file only by its
   place in its own [sample](words.md#sample) folder. Use **Choose folder…** and pick that folder to supply all of them at once.
2. Click **Import**. It makes a new song, and the one you have open stays in **Songs…**. The list stays with the new song.

What comes along:

- Notes, sample tracks, tempo, time signature, volume, pan, and the automation of tempo, volume and pan.
- Beats and basslines. Each of their instruments becomes a track, with the notes written out as often as the beat plays.
- Channels of the mixer. A channel with several tracks becomes a group. One with a single track becomes part of that track.
- AudioFileProcessor becomes our [Sampler](words.md#sampler), TripleOscillator and Kicker our Synth, and LB302 our Bass line, with settings that come near.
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

[Filters](words.md#filter), effects, further microphones, volume curves and the pitch of single notes on pads do not come along. A kit can
be up to 512 MiB when unpacked. A damaged kit, or one with a file outside its own folder, is refused.

## Open a tracker module

Choose **Other programs › Import tracker module…** in the project menu, or drop a `.mod`, `.xm`, `.it` or `.s3m` file on the window. Bloodline shows
its length, channels, samples and what cannot come along. Choose **Import** to open it as a new song.

- Every instrument that plays gets a track with its samples, loops, volumes and tuning. The volume envelopes of XM and IT become
  [attack](words.md#attack), decay, sustain and [release](words.md#release).
- Slides, vibrato and chords of quick notes bend the notes, and moves of the volume become automation. A track has one pitch
  wheel and one fader, so where notes of the same instrument overlap, these moves are left out.
- The song plays once, up to where it would start again. The main volume begins at −6 dB, because many channels add up.
- Tremolo, moves from left to right, filters, and notes that begin inside a sample do not carry over.
  **What the import changed…** counts them.

## Open a Renoise song

Drop an **.xrns** file on the page or choose **Other programs › Import Renoise song…** in the project menu.
The preview lists the sample slots it found, missing recordings and devices left out. Click **Import** to
make a new song. The current song stays in **Songs**.

Patterns become editable notes in playing order. Tempo and lines per beat set their positions.
When one track uses several instruments or sample offsets, Bloodline gives each its own track.
A single sample plays in Sampler. Several samples use their key and [velocity](words.md#velocity) zones.
WAV and FLAC playback depends on the browser. Loops in samples play forward or back and forth.
The preview says when one only went backwards, which plays forward instead.

Check the mix after importing. Volume and pan curves are approximate. Cuts and retriggers
on note lines come across, but slides, plugin sounds and effects do not.
