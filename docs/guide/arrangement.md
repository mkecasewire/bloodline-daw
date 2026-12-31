# The arrangement

[First song and guide index](README.md) · [Time and tempo](time.md) · [Shortcuts](shortcuts.md)

Time runs from left to right. Each row is a **track**. A **clip** plays part or all
of a recording or a list of notes. Several clips can use the same recording.
To hear clips together, place them on separate tracks at the same bar, or try them
in the [clip launcher](launcher.md).

## Find your place

The thin strip below the top buttons is a map of the song. Drag the box to move
around. Pull a side of the box to zoom. Double-click the map to see the whole song.

You can also drag the numbered ruler sideways to scroll, down to zoom in or up
to zoom out. Right-click the ruler to show **Bars**, **Time** (minutes and seconds)
or **Both**. Press **Z** to see the selection up close, or the loop if nothing
is selected. **Shift+Z** goes back to the previous view.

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
**All tracks** at its top to see all strips there. The clip launcher always has every track.

**Hidden tracks still play, and nothing happens to them unseen:**

- Selecting leaves them out: **Select all clips**, dragging across rows, and Shift+click on tracks. So **Delete**, **Cut** and
  **Duplicate** leave them alone.
- What can only be done to all of them asks first: **Insert silence here**, **Remove this time** and **Repeat this time**, and
  deleting a group with hidden tracks in it.
- If you paste or move clips onto a hidden track, or go to one with the search, it comes back.

## Grab the right part

![The name strip across the top of the pink Backbeat melody clip. Drag here to move it.](arrangement.png)

| Grab here | What happens |
| --- | --- |
| Name strip across the top of a clip | Click to select. The start marker goes to the beginning of the clip, so **Space** plays from there; a song that is playing goes on. Shift-click or Ctrl-click to add or remove a clip. Drag to move the selection. Ctrl-drag makes a copy. |
| Waveform or empty space | Click to place the start marker and clear the selection. Drag to select a stretch of time. Drag across rows to include more tracks. Ctrl+Alt-drag slides the sound inside the clip. |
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
**Gain** in decibels and **Fade in** or **Fade out** in seconds.

## Cut, copy and join

Right-click a clip or inside your selection. The entries keep their places, and those that do not suit the
selection are grey.

- **Cut** takes the selection out. **Copy** leaves it in place. Right-click empty
  space on the destination track and choose **Paste**. The marker moves to the
  end of the copy, ready for another paste.
- **Delete** leaves a gap. Later music stays in time.
- **Split** cuts selected clips at the start marker. Select the clips first, then click
  the ruler to set the marker inside them. Both pieces stay selected. With a time selection,
  Split cuts at both ends of the range.
- **Edit › Join** puts two continuous pieces of the same file back together. They must
  touch on one track, have matching gain and have no fades where they meet.
- **Edit › Rename** changes the selected clip's name. **Select all clips** in the menu of an empty place, or **Ctrl+A**, selects the
  whole arrangement. **Time › Loop selection** [repeats a passage](time.md) during playback.
- **Edit › Colour…** gives all selected clips a colour of their own, for example for the choruses. It
  stays with copies and pieces, and on another track. **Like the track** takes it away again.
- **Notes › Edit notes** opens a [note clip](notes.md). **Notes › Export MIDI** saves the notes
  from the selected note clips.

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

Press **Cut** for one clip per slice. Mute, move or repeat them like any other clip. One **Undo** brings the loop back.

To make the loop swing, select its clips and choose **Time › Groove…**: see
**Swing, or the feel of another clip** in [Writing notes](notes.md).

## Cut out pauses

Select one or more audio clips, right-click and choose **Time › Cut out pauses…**. The waveform shows the sound that stays bright and the pauses dimmed.

- Adjust **Threshold** and **Shortest pause** to find the gaps, and **Before** and **After** to leave a little room around each phrase.
- Turn on **Close the gaps** to pack spoken words back-to-back from the start of the clip.
- With several clips selected, **Cut at the same places** cuts them together, and only where all are silent. It turns on by itself for
  clips on different tracks that sound at the same time, so that two voices stay in step when you close the gaps.
- To keep a short pause between phrases instead of none, set **Before** and **After** to half of it each.
- To take out breaths too, raise **Threshold** until they are dimmed.
- **+** and **−** under the picture zoom it, and the arrows move along the clip.
- **Listen** plays the song with the pauses cut out, from the left edge of the picture. **Stop listening**, or any change in the panel,
  brings the song back as it was.

Press **Cut out pauses** to remove the silence with short fades, or **Split only** to keep every piece in place. One **Undo** restores the original clips.
If a recording cannot be read, the panel says so and goes by the picture of the waveform instead.

## Blend two clips

Where two audio clips touch, a **crossfade** turns one into the other without a hard cut.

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

## Name the parts of your song

Place the start marker where a part begins and press **Shift+M**, or right-click the numbered
ruler there and choose **Name this part**. Type a name, such as Verse, and press **Enter**.
The part lasts until the next name. The song map at the top shows where each one begins.

- Click a name to go there. **Shift+Page Up** and **Shift+Page Down** go from part to part.
- Double-click the ruler beside a name to loop that part.
- Drag a name to move where the part begins. It goes from bar line to bar line, or to the lines of the grid that you chose. With **Alt** it goes
  to the start of the nearest sentence: where sound begins after a short pause in a recording. Without one within five seconds it goes anywhere.
- If the ruler shows only the time, parts go to sentences without **Alt** too, and so does a new one. With bars in the ruler, find
  [Name a part at the nearest sentence](app) with **Ctrl+K**. The level that counts as sound is the **Threshold** of **Cut out pauses…**.
- Double-click a name to rename it, or right-click it for a colour or **Delete**.

Clips and time selections snap to the beginning of a part. The names stay on their bars when
you move clips. **Insert silence here**, **Remove this time** and **Repeat this time** take them along.

## Find the parts of a finished song

A song that you imported as one long recording has no names yet. Select its clip, right-click it and choose
**Edit audio › Find its parts…**. Bloodline compares the recording with itself, bar by bar: how loud it is, how bright, and which chords it
has. Where that changes for good, a new part begins, and parts that sound alike get the same letter.

- Borders that are clear become named parts at once. One **Undo** takes them all away.
- Paler names with a question mark are guesses. Click one, in the panel or over the ruler, to agree with it. With the keyboard,
  **Delete** takes it away. The percentage under a border says how sure it is.
- **Verse, chorus** turns the letters into words. It guesses them: the loudest part that comes back becomes the chorus.
- **Cut there** cuts the clip at the names. A guess that you did not agree with is left out.

A part needs at least four bars. Two parts with the same sound and other words count as alike. If the recording has no clear
beat, the bars of your song are used and every border is a guess. The guesses are not saved with the song.

## Try another order of the parts

Once your parts have names, right-click the numbered ruler and choose **Order of the parts…**. It is also under
**Play and write** in the project menu. Each part is a block with its name, colour and length. What comes before the first name is
called **Start**.

1. Drag a block to another place. Drag with **Ctrl** (**Cmd** on a Mac) or press **Copy** to have it twice, and press **Leave out** for a
   part you don't want.
2. Click a block and press **Listen** to hear the new order from there. The song itself stays as it is, and you can go on changing the
   order while it plays.
3. Press **Apply**. Clips on all tracks, automation, chords, names, tempo and time signatures go along. One **Undo** brings the old
   order back.

A clip that goes on into the next part stays whole while the two parts stay together. Otherwise it is cut at the border, with a very
short fade. A video stays where it is, and frozen tracks that this changes play live again. With the keyboard, **Up** and **Down** move
the chosen block and **Delete** leaves it out.

## Fit the song to 15, 30 or 60 seconds

For a video, a spot or a contest that needs an exact length, right-click the numbered ruler and choose
[Fit to a length…](app).

1. Press **15 s**, **30 s** or **60 s**, or type a length such as `45` or `1:30` and press **Enter**. A length beyond that of the song
   repeats bars.
2. Compare up to three ways. Each lists the bars that stay. They keep the beginning, the end and, if there is room, a chorus. A part called
   Chorus, Hook, Refrain or Drop counts as one; without such a name Bloodline looks for the bars that come again most.
3. Press **Listen** for all of it, or **Hear join 1** for the place where two pieces meet. Press it again for the next join and the end.
4. Press **Open as a variant**. The new song opens as **30 seconds**. The long one stays as it was under [Variants](storage.md).

The tempo changes by 3% at most, and recordings follow it. The last sounds fade out in time, so **Export** with **Whole song** gives a file of
exactly that length. Lyrics and a video keep their place, and frozen tracks may play live again.

## Shape the level inside a clip

For a word that is too loud, or a swell that belongs to one clip, select the clip and turn on **Level line** in its details at
the bottom. A blue line appears over the waveform.

- Click the line to add a point, up to 32 in a clip. Drag a point up for louder or down for quieter.
- The middle is the level the clip had, the top is twice that (+6 dB) and the bottom is silence. A point stops for a moment
  at the middle; hold **Alt** to place it close by.
- Double-click a point to remove it.
- Drag the round handle in the middle of a line up or down to [bend the line](automation.md). Double-click the handle to make it
  straight again.
- Without a mouse, press **L** and use the [keys for points](shortcuts.md).

The waveform shows the result. The line adds to the clip's gain and fades, and moves with the sound when you move, copy, cut
or reverse the clip. It stays when you switch **Level line** off, which only hides it. Tools such as **Clean up…** work on the
recording without the line, which then works on the result; you hear it in **Before** and **After**. Loops in the
[clip launcher](launcher.md) have a line too.

## Make copies

**Duplicate** puts one copy straight after your selection. For more, choose
**Edit › Repeat…**. Type the number of **Extra copies** and press **Enter**. Or choose
**To the end of the song** or **To the end of the loop**. The last copy stops
at that point. The end of the song is the end of the last clip.

A group of clips repeats as a pattern, keeping the gaps. If the pattern is
within a hundredth of a beat of a whole number of beats, the copies start on
that whole-beat spacing. One **Undo** removes the copies and restores anything
they covered.

For one clip, hold **Alt+Shift** and drag its right edge. Pull back to remove
copies before you let go. The edge still snaps. Turn **Snap** off to finish
between grid lines.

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

## Make a whole song from a few bars

You have eight good bars and no song? Drag across them on all the tracks they use, or select their clips. Right-click and choose
**Edit › Make a song from this…**. It takes 4 to 32 bars. In the [clip launcher](launcher.md), right-click a cell and choose
**Use elsewhere › Make a song from this…** to use its whole row.

1. Choose one of the six plans at the top, such as **Pop, 3 minutes** or **Short video, 30 s**. The length fits your tempo in whole
   bars, and the line at the bottom says how long the song will be.
2. The picture shows which track plays in which part. Click a square to let a track play there, or to silence it.
3. Bloodline guesses from the name, the instrument and the notes what each track does. Click **Drums**, **Bass**, **Chords**, **Lead**,
   **Voice** or **Other** beside its name until it is right. The squares of tracks of that kind then follow the plan again.
4. Switch off what you don't want between the parts. **Drum fills** change the last two beats. A **Riser** leads up to a drop or chorus,
   and a **Crash** begins it; both come from the built-in sounds and get a track of their own. **Opening filter** takes the
   highs away from chords and melodies at the start of a build and brings them back.
5. **Behind the song** writes it after your last clip. **At the start marker** needs empty space there. Nothing is written over.

Press **Make the song**. You get ordinary clips, named parts and automation to change as you like. One **Undo** takes all of it
back. Your loop stays where it was: to have only the song, select its bars and choose **Time › Remove this time**. Automation
of groups and of the main track isn't repeated.

## Copies that change together

Press **Ctrl+Shift+D**, or right-click a clip and choose **Edit › Duplicate linked**. The copy shares what is in the clip: change
a note in one and it changes in all, in one step for **Undo**. For audio that is the gain, the level line, the pitch and the
tempo, and the fades of copies that show the same part. Linked clips have a mark of two squares beside the name. Select one and
the others get a faint outline.

- Each copy keeps its own place, length, name and colour. If you split one, both pieces stay linked.
- **Edit › Make independent** lets the selected copies change on their own again. The others stay linked.
- **Edit › Copy linked to launcher** does the same with a cell of the [clip launcher](launcher.md).
- **Duplicate**, **Copy** and **Repeat…** make independent copies, as before.
- An effect or another tool that makes a new sound for the clip reaches the copies that show the same part. The
  others keep the old sound and become independent.
- If a copy is on a frozen track, unfreeze that track before you change any of them.

## Keep clips together in a box

A chorus of ten clips on six tracks is easier to move as one thing. Select the clips, right-click one and choose
**Edit › Put into a box**, then type a name. A thin frame with that name shows what belongs together.

- Click any clip in the box to select them all. Move, copy, repeat, colour or delete them as usual.
- A copy is a box of its own. **Split** at the start marker cuts the box in two.
- Double-click a clip to open the box. Now you can change single clips. Click beside them to close it again.
- What you record or drop inside the frame does not join the box.
- **F2** renames a selected box. **Edit › Take the box away** leaves the clips where they are.

A box only groups. It changes nothing in the sound, the automation or an export.

## Move a section of the song

Drag across a waveform, then right-click inside the range. These three commands
affect **every track**, even if you only dragged across one. They also move loop
boundaries with the music.

- **Time › Insert silence here** opens a gap at the start of the selection, as long as
  the selection.
- **Time › Remove this time** cuts out the section and pulls later music back to close
  the gap.
- **Shift+Delete** does the same and also works with clips selected. Use it to take an
  answer out of a conversation: every voice stays in step.
- If music lies under what was cut, the status bar then offers **Close the gap only on the voices**. The music runs on as it was, and the
  voices, names of parts and lyrics move up. Bloodline takes a track for music if a **Compressor** or **Make room** on it follows a recording
  under **Sidechain**, as in the podcast template. For any other, right-click its name and choose **Tracks together › Runs on when time is
  removed**. There is no offer if the tempo changes behind the cut. This browser keeps the mark, not the saved file.
- **Time › Repeat this time** inserts a copy after the section and moves later music
  along to make room.

## Edit one audio clip

Right-click one audio clip. **Edit audio › Turn upside down…** flips the waveform above
and below its centre line on both channels. This changes polarity. To play
backwards, open **Edit audio** and choose **Reverse**.

| Edit audio command | What changes |
| --- | --- |
| **Reverse** | Plays the selected clip from end to beginning. |
| **Swell before…** | Lets a reversed reverb grow into the clip. See below. |
| **Normalise…** | Changes the whole clip's level. Use **Highest peak** for the loudest instant in dBFS or **Loudness** for the overall level in LUFS. Adjust the target with **−** and **+**. Loudness can fall short to keep peaks under −1 dB. |
| **Remove silence at the ends** | Trims quiet ends. The part you keep stays in time. Pauses in the middle stay too. |
| **Make mono** | Combines left and right into one channel. |
| **Swap left and right** | Exchanges the two sides of a stereo clip. |
| **Remove offset** | Centres the waveform around zero. It leaves the timing alone. |

For **Normalise…** and **Turn upside down…**, wait for **Ready to compare**.
Listen with **Before** and **After**. **Stop** ends the preview or stops a job
in progress. **Retry** starts a stopped job again. **Apply** keeps the result.
**Cancel** leaves the clip alone.

**Swell before…** has a panel of its own. The other edits take effect straight away. **Remove silence at the ends** trims
the existing clip. The other commands under **Edit audio** make a new recording
of just the part the clip plays. Other clips using the original recording stay
as they were. Use **Undo** to go back.

## More for one audio clip

Right-click the clip and look under **Sound**, **Edit audio**, **Takes**, **Time** or **Notes** for these. Each leaves the original recording in the project.

| Command | What it does |
| --- | --- |
| **Clean up…** | Takes out **Noise**, **Hum** or **Clicks**, makes pauses silent with **Silence**, or rebuilds clipped **Peaks**. Choose **Less room** to soften reflections after words. Start at 70% strength, compare before and after, then use **Hear what was removed**. If you hear the ends of words, lower **Strength**. At 0% the sound is unchanged. For noise you can drag over a place that holds nothing else. |
| **Remove a sound…** | Takes one cough, chair or phone out of a good take. See **Remove a sound from a take** below. |
| **Draw the wave…** | Repairs one click by hand, sample by sample. See [Repair a click by drawing](sound.md). |
| **Tidy a voice…** | Turns down pops, breaths and mouth clicks. See **Tidy a voice** below. |
| **Cover a word…** | Puts silence, a tone or something else over words that must not be heard. See **Cover a word** below. |
| **Correct pitch…** | Brings a sung line in tune. See [Mixing](mixing.md). |
| **Add backing voices…** | Sings along with a voice. See below. |
| **Match the timing…** | Moves the words of doubled voices to where the lead sings them. Needs two or more clips. See below. |
| **Beats…** | Makes a live recording keep time. See [Time and tempo](time.md). |
| **Effect…** | Puts one effect, such as a reverb or an amp, on just this clip. Choose **Effect** and set it, listen, then **Apply**. What rings on is kept for up to 10 seconds, as far as there is room before the next clip. |
| **Web effect…** | Works the same way with five extra effects from the DaisySP collection. |
| **Tempo and pitch…** | Makes a new recording that is longer, shorter, higher or lower. See [Time and tempo](time.md). |
| **Find key and chords** | Lists the most likely keys and the chords with their times. |
| **Find its parts…** | Names the intro, verse and chorus of a finished song. See **Find the parts of a finished song** above. |
| **Split into parts…** | Choose **Drums, bass, voice, rest**, hits and tones, a repeating backing and what changes, or the centre and sides of a stereo mix. |
| **Turn into notes…** | Writes a [note clip](notes.md) from a melody or a beat. |
| **Turn into drums…** | Makes a drum clip from beatboxing or taps on a table. See [Beatbox a rhythm](ideas.md). |
| **Play as instrument** | Plays the clip from the keys. **Put on a drum pad…** puts it on a pad. See [Play a clip as an instrument](sound.md). |

## Listen to the four parts

Right-click an audio clip, open **Split into parts…** and choose **Drums, bass, voice, rest**.
Bloodline looks for short attacks, one low line and a changing sound in the middle. A lead instrument
can come through as a voice, especially in mono. Some of a kick can come through in the bass.

Click a part to hear it, **Stop** to stop listening or **Cancel** to leave the song alone.
**Use four tracks** puts the parts in a group below the clip and turns the original clip down to zero.
The tracks keep the clip's timing and fades. **Undo** takes the whole group away and restores the clip.

## Put a voice over other music

Choose **Import › Voice over other music…** in the project menu. You can also select two audio clips first.

1. Choose a file for the voice and one for the music. **Swap the two** turns them around. Press **Put together** and wait: both songs
   are split into parts as above, and Bloodline looks for their beats and keys.
2. The voice gets the tempo of the music, and moves up or down by the fewest steps that make the keys agree.
3. Up to three bars are offered for the voice to begin, each where a part of the music starts. The best comes first. Click one to
   listen, and again to stop.
4. Press **Add to the song**. The voice and the music become two groups behind what is there, and **Undo** takes both away.

Move the clip of the voice to begin elsewhere, and change its pitch and tempo in the clip editor as you would for any clip.
You need permission before you publish other people's songs.

## Add backing voices

A chorus sounds bigger with more voices behind it. Select a clip in which one person sings, right-click it
and choose **Sound › Add backing voices…**.

1. Choose up to four voices. Each sings a third, a fifth, a sixth or an octave above or below the melody, or
   doubles it.
2. Check **Key** and **Scale**. They begin with the key of the song. A wrong key gives wrong notes.
3. Turn on **Follow the chords** if the song has chords in other tracks. Each voice then takes the nearest note
   of the chord that is heard. That takes longer, because Bloodline listens to the song first.
4. Press **Listen in the song**. You can change **Level** and **Spread**, from left to right, meanwhile.
5. Press **Keep the voices**. They become tracks in a group called **Backing voices**, and **Undo** takes all of
   them away again.

The voices differ a little in time, pitch and vibrato. Your recording stays as it is. If you edit it later,
delete the group and add the voices again.

This works for one voice at a time. Speech, two voices at once and a lot of echo go wrong: the voices then
wobble, sing odd notes or are not found at all. Put reverb on the track instead of recording it.

## Match the timing of doubled voices

Doubles and backing voices sound loose when words start and end a little apart. Click the clip of the lead, then Shift-click the
clips that sing along, up to eight. Right-click one of them and choose **Takes › Match the timing…**. [Match the timing…](app)

1. Check **Lead**. **−** and **+** beside it let another of the chosen clips lead. With several doubles, choose the one in the picture below it.
2. The picture shows the lead, and the double as it was and as it becomes. A red place holds something else than the lead sings:
   it stays as it is.
3. **How close** goes from loose to **Exact**. At 80% a little of the looseness stays, which often sounds more natural.
4. **Move at most** is how far a word may move. Make it smaller if a word goes to the wrong place, larger if a word is left behind.
5. **Before** and **After** play the lead and the doubles together. Switch **Only these tracks** off to hear the rest of the song too.
6. Press **Apply**. Each double gets a new recording in its clip, and one **Undo** brings the old ones back. Your recordings stay in the
   project.

The pitch stays, and pauses are not stretched: a longer one gets silence in the middle, a shorter one loses some of it. A clip may begin
or end a little earlier or later if there is room on its track.

It compares how the sound of the two develops, so it works best when both sing the same words. A part an octave away, much
echo or other instruments in the recording can be left alone. If a double lies more than half a second off, use
**Time › Line up** first or drag it.

## Let a swell lead into a word

Before the first word of a chorus, a reverb that runs backwards pulls the listener in. Select the clip that begins with the word,
right-click it and choose **Edit audio › Swell before…**. It works for several clips at once.

1. Set **Length**, from 1 to 16 beats. The swell always ends where the clip begins. Near the beginning of the song it is shorter.
2. **Made from** is how much of the beginning of the clip goes into the reverb. One beat is mostly the first word.
3. Choose the **Room** and its **Brightness**. A small room rings briefly, so its swell can be shorter than you set.
4. Press **Listen in the song**. You hear the bar before the clip and the clip, over and over, and can change **Level** meanwhile.
5. Press **Add**. The swell is a clip with a fade on the next empty track, or on a new track called **Swells**.

The swell stays where it is when you move the other clip, so select both to move them together. **Undo** takes it away.
If the clip begins with silence, trim that first: otherwise there is a gap between the swell and the word.

## Remove a sound from a take

**Edit audio › Remove a sound…** shows the spectrum of an audio clip: time from left to right, low sounds at the bottom, louder ones
darker. [Remove a sound…](app)

1. Zoom in on the noise with Ctrl and the wheel, or with **+** beside **Time**. The wheel alone moves through time. With Alt it
   does the same for the pitch.
2. Choose **Box** or **Free shape** and draw over the noise. For a phone or a whistle choose **Tone** and click on its lowest line.
   Its overtones go with it.
3. **Fill from around** brings the place to the level of what sounds before and after it, and held notes go on through it.
   **Turn down** makes everything in the shape quieter by as much as you set.
4. **Before** and **After** play a second on both sides of the last shape. **Hear what was removed** plays only what is taken away. If
   you hear music in it, draw a smaller shape.
5. Draw more shapes if you need to. **Undo** takes back one at a time. **Apply** puts a new recording in the clip, as one step.

Everything more than a few milliseconds before or after a shape stays exactly as it was. The original recording stays in the project. A note
that begins or ends under the noise cannot be brought back, so keep shapes as short and as low as the noise.

## Tidy a voice

**Takes › Tidy a voice…** looks through an audio clip for three things and marks them below its picture: **Pops**, the thumps of
air on a p or b, **Breaths**, and **Clicks** of the lips and tongue. [Tidy a voice…](app)

1. Set how far each kind is turned down. Breaths only become quieter, because a voice without any sounds odd. Move a slider all the way
   to the right to take them out, or to the left to keep them as they are.
2. Click a mark to leave that place alone. It becomes a thin line. Click it again to turn it down.
   Marks that lie close together go as one until you zoom in.
3. Zoom in with **+** and move with the arrows. **Before** and **After** play the part in view, and **Hear what was removed** plays only
   what is taken away.
4. **Apply** puts a new recording in the clip, as one step to undo. The original recording stays in the project.

It can be wrong, so listen first. With music or much noise under the voice the panel warns you, because then the marks are often wrong.
Recordings at 8 kHz hold too little to tell an f from a breath.

## Cover a word

For a version that radio can play, some words must not be heard. Drag across the word in the arrangement, or select the clip, then
right-click and choose **Takes › Cover a word…**. [Cover a word…](app)

1. Zoom in with **+** and drag over the word in the picture. Its borders move to the quietest place within 30 ms and get short fades,
   so a drag that is a bit off does not click.
2. Choose what is heard instead: **Silence**, **A tone**, the word **Backwards**, a **Dull** version that keeps only its melody, or the
   **Music alone** in a finished stereo mix.
3. Press **After** to hear the place with two seconds before and after it.
4. The list holds every covered place. Click one to choose another way or move its start and end by 10 ms, or press **×** to take it back.
   If the song has [lyrics](lyrics.md) with times, click a line beside the list to go there.
5. **Apply** puts a new recording in the clip, as one step to undo. Everything outside the places stays exactly as it was.

Open the panel again on the same clip, even after you saved and closed the song, and the places are still there to change or take back. The
original recording stays in the project, and in a copy of the song that you save. Send an export if nobody may hear the words.
If you change the clip with another audio edit afterwards, the list starts again from the result.

**Music alone** is an estimate. It needs a stereo mix with the voice in the middle, and some of the voice can stay audible. Listen to
every place before you give the song away.

## Work with tracks

Right-click empty space for **Add audio track** or **Add instrument track**.
The second gives you a synth. **New note clip** starts a [part to edit](notes.md).

Drag a track name on the right to reorder the rows. Drag the bottom edge of
a track header to change its height. The triangle before the name folds the
row. Alt-click it to fold or open all the rows. While all are folded, new tracks come folded too. Double-click the name for effects.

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
- **Group** puts the track in a new group. **Tracks together › Ungroup** keeps the members.
  With a return track present, **Send and delay › Send to…** routes a copy of the sound to it.
  See [Mixing](mixing.md).
- **Show automation** opens [lanes](automation.md) for volume and other controls. **Freeze and flatten › Freeze**
  replaces a heavy chain of effects with [finished audio](mixing.md).
- **Export › Send as a file…** prepares [tracks to share](sharing.md). **Export › Export MIDI**
  saves the track's notes when it has note clips.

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
