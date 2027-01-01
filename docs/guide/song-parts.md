# Build the whole song

[First song and guide index](README.md) · [The arrangement](arrangement.md) · [Launching loops](launcher.md)

## Name the parts of your song

Place the start marker where a part begins and press **Shift+M**, or right-click the numbered
ruler there and choose **Name this part**. Type a name, such as Verse, and press **Enter**.
The part lasts until the next name. The song map at the top shows where each one begins.

- Click a name to go there. **Shift+Page Up** and **Shift+Page Down** go from part to part.
- Double-click the ruler beside a name to [loop](words.md#loop) that part.
- Drag a name to move where the part begins. It goes from [bar](words.md#bar) line to bar line, or to the lines of the [grid](words.md#grid) that you chose. With **Alt** it goes
  to the start of the nearest sentence: where sound begins after a short pause in a recording. Without one within five seconds it goes anywhere.
- If the ruler shows only the time, parts go to sentences without **Alt** too, and so does a new one. With bars in the ruler, find
  [Name a part at the nearest sentence](app) with **Ctrl+K**. The level that counts as sound is the [**Threshold**](words.md#threshold) of **Cut out pauses…**.
- Double-click a name to rename it, or right-click it for a colour or **Delete**.

[Clips](words.md#clip) and time selections snap to the beginning of a part. The names stay on their bars when
you move clips. **Insert silence here**, **Remove this time** and **Repeat this time** take them along.

## Make a whole song from a few bars

You have eight good bars and no song? Drag across them on all the [tracks](words.md#track) they use, or select their clips. Right-click and choose
**Stretch › Make a song from this…**. It takes 4 to 32 bars. In the [clip launcher](launcher.md), right-click a cell and choose
**Use elsewhere › Make a song from this…** to use its whole row.

Muted tracks are left out. With two to four tracks and no lead or voice, the chorus or drop uses them all.
If the verse would sound the same, it holds one track back, usually the chords. **Bass player** set to
**With the kick** plays roots in parts without a kick, unless you already drew automation for its style.

For a first try, press **Make the song** at once. You get a rough song of about two and a half minutes. To choose first:

1. Three proposals stand at the top. **Grows slowly** holds the drums back and lets the bass in later, **Melody first** opens with
   the tune, and **Drums first** with the [beat](words.md#beat). Each has a break without drums and a last part where everything plays.
2. Press **Listen** to hear the whole song before anything is written. Choose another proposal while it plays, and it goes on at the
   same bar. Click the name of a part to hear it from there. **Riser** and **Crash** are only made with the song.
3. Below are six plans of other lengths, such as **Pop, 3 minutes** or **Short video, 30 s**. The length fits your [tempo](words.md#tempo) in whole
   bars, and the line at the bottom says how long the song will be.
4. The picture shows which track plays in which part. Click a square to let a track play there, or to silence it.
5. Bloodline guesses from the name, the instrument and the notes what each track does. Click **Drums**, **Bass**, [**Chords**](words.md#chord), **Lead**,
   **Voice** or **Other** beside its name until it is right. The squares of tracks of that kind then follow the plan again.
6. Switch off what you don't want between the parts. **Drum fills** change the last two beats. A **Riser** leads up to a drop or [chorus](words.md#chorus),
   and a **Crash** begins it; both come from the built-in sounds and get a track of their own. **Opening filter** takes the
   highs away from chords and melodies at the start of a build and brings them back.
7. **Changes every 8 bars** keeps long parts alive: a fill of the drummer, a track that is silent for a bar, or a [filter](words.md#filter) that opens,
   by turns.
8. **Behind the song** writes it after your last clip. **At the start marker** needs empty space there. Nothing is written over.

**Make the song** gives you ordinary clips, named parts and [automation](words.md#automation) to change as you like. One **Undo** takes all of it
back. Your loop stays where it was: to have only the song, select its bars and choose **Time › Remove this time**. Automation
of groups and of the main track isn't repeated.

## Move a section of the song

Drag across a [waveform](words.md#waveform), then right-click inside the range. These three commands
affect **every track**, even if you only dragged across one. They also move loop
boundaries with the music.

- **Time › Insert silence here** opens a gap at the start of the selection, as long as
  the selection.
- **Time › Remove this time** cuts out the section and pulls later music back to close
  the gap.
- **Shift+Delete** does the same and also works with clips selected. Use it to take an
  answer out of a conversation: every voice stays in step.
- If music lies under what was cut, the status bar then offers **Close the gap only on the voices**. The music runs on as it was, and the
  voices, names of parts and lyrics move up. Bloodline takes a track for music if a [**Compressor**](words.md#compressor) or **Make room** on it follows a recording
  under [**Sidechain**](words.md#sidechain), as in the podcast template. For any other, right-click its name and choose **Tracks together › Runs on when time is
  removed**. There is no offer if the tempo changes behind the cut. This browser keeps the mark, not the saved file.
- **Time › Repeat this time** inserts a copy after the section and moves later music
  along to make room.

## Try another order of the parts

Once your parts have names, right-click the numbered ruler and choose **Order of the parts…**. It is also under
**Play and write** in the project menu. Each part is a block with its name, colour and length. What comes before the first name is
called **Start**.

1. Drag a block to another place. Drag with **Ctrl** (**Cmd** on a Mac) or press **Copy** to have it twice, and press **Leave out** for a
   part you don't want.
2. Click a block and press **Listen** to hear the new order from there. The song itself stays as it is, and you can go on changing the
   order while it plays.
3. Press **Apply**. Clips on all tracks, automation, chords, names, tempo and [time signatures](words.md#time-signature) go along. One **Undo** brings the old
   order back.

A clip that goes on into the next part stays whole while the two parts stay together. Otherwise it is cut at the border, with a very
short fade. A video stays where it is, and [frozen](words.md#freeze) tracks that this changes play live again. With the keyboard, **Up** and **Down** move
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

## Find the parts of a finished song

A song that you imported as one long recording has no names yet. Select its clip, right-click it and choose
**Stretch › Find its parts…**. Bloodline compares the recording with itself, bar by bar: how loud it is, how bright, and which chords it
has. Where that changes for good, a new part begins, and parts that sound alike get the same letter.

- Borders that are clear become named parts at once. One **Undo** takes them all away.
- Paler names with a question mark are guesses. Click one, in the panel or over the ruler, to agree with it. With the keyboard,
  **Delete** takes it away. The percentage under a border says how sure it is.
- **Verse, chorus** turns the letters into words. It guesses them: the loudest part that comes back becomes the chorus.
- **Cut there** cuts the clip at the names. A guess that you did not agree with is left out.

A part needs at least four bars. Two parts with the same sound and other words count as alike. If the recording has no clear
beat, the bars of your song are used and every border is a guess. The guesses are not saved with the song.
