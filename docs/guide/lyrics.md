# Lyrics

[First song and guide index](README.md) · [Recording](recording.md) · [Chords of the song](chords.md)

Keep the words of a song with the song. Each line knows when it begins, so you can sing from the screen, find a verse by its
words and hand out subtitles.

## Put the words in

1. Click the project name and choose **Play and write › Lyrics**, or press **Ctrl+K** and type lyrics. [Lyrics](app)
2. Copy the words from anywhere and paste them into the field at the top. Each line of the text becomes a line of the
   lyrics, and empty lines stay as gaps between verses.

You can also type a line and press **Enter**. To change a line, click it in the list and type. With a line chosen, pasted
lines go below it. A song holds 2,000 lines.

## Say when each line begins

1. Move the start marker to the beginning and press **Space** to play.
2. Press **T**, or click **Set time**, at the moment each line begins. The next line is chosen for you.
3. When nobody sings for a while, click **Pause**. Nothing shows from there until the next line.

To correct one line, choose it in the list and press **T** at the right moment, or drag it in the lane. **No time** takes the
time of a line away. The page **Times** shows the time of each line, and which lines still have none. While you type in the field, **T** is a letter, so use the button or click outside first.

## The lane under the ruler

The lane shows each line from where it begins to where the next one does. Click a line to go there, drag it to move its
beginning, and double-click it to change its words. Lines stay on the [grid](words.md#grid) unless you hold **Alt**, and between their neighbours. **Hide**
at the left puts the lane away, and the words stay in the song. [Lyrics: Show or hide the lane](app)

While the lane shows, the lines also lie over the picture of a recording that you select, so you can see which word is where.

Lines move along when you insert, remove or repeat time. They stay on their [beat](words.md#beat) when you change the [tempo](words.md#tempo).

## Sing from the screen

The page **Sing** of the panel shows the line that is sung now and the next one. For a whole screen, click **Large view**. It shows the present line in large letters and the next one below it, big enough to read from where the
microphone stands. Open the [recording panel](recording.md) first if you want its buttons to stay in view. The large view goes on
during a take, but words and times cannot be changed until you stop. Press **Esc** or **Close the large view** to go back.
[Lyrics: Large view for singing](app)

## Print the words with the chords

Write the [chords of the song](chords.md), give the lines their times, and click **Sheet…** in the lyrics panel. Each [chord](words.md#chord) stands
above the syllable that is sung when it begins. [Lyrics: Sheet with words and chords…](app)

- Within a line, Bloodline spreads the time evenly over the letters. If a chord stands a little off, drag it to its letter,
  or click it and press **←** or **→**. The line then keeps its chords as they are, also when the chord [track](words.md#track) changes.
  **Use the song’s chords again** puts them all back.
- [Named parts](song-parts.md), and lines in brackets such as `[Chorus]`, become headings.
- **Key** and **Capo** change the chords on paper only. The song keeps sounding as it does. With a capo on fret 2, the sheet shows the
  shapes to play there.
- **Fit one page** takes the largest letters that need one page. **2** columns help with long songs.
- **Print…** opens the print window of the browser, where you can also save a PDF.

## Share the sheet as ChordPro

**Save ChordPro** writes the sheet as plain text that many songbook programs open, with the key and the capo you chose. **Import…**
reads such files (`.cho`, `.chordpro`, `.crd`, `.pro`). Their words and chords come in without times, because the file has none.
The chords stand on the sheet at once. They don't go to the chord track.

## Open and save files

Click **Files…** in the lyrics panel. **Import…** opens an `.lrc`, `.srt`, `.vtt` or ChordPro file, and you can drop one on the window too. It takes the place of the lyrics in
the song, and **Undo** brings the old ones back. Karaoke files come in with their notes, as told below. The buttons below **Save the lyrics as** make a file. They are also in the **Export…** window.

| File | What it is for |
| --- | --- |
| **LRC** | Music players that show the words. Lines without a time stay in it, without one. |
| **SRT** | Subtitles for a video. Only lines with a time are in it. If the song has a [video](files.md), times count from its first picture. |
| **VTT** | Subtitles for a web page, as WebVTT. Like SRT, but with the times of the words, which many players colour as they are sung. |
| **Text** | Reading and playing along. The [chords of the song](chords.md) stand above the words, about where they change. |

## Notes to yourself

“Breath too loud here”, “try a second voice”: write it down where it is to be done.

1. Press **Shift+Enter**. The note belongs to the selected time or [clip](words.md#clip), or else to the start marker. While the song plays, it belongs
   to the moment you hear. [To do: add a note here](app)
2. Type the note and press **Enter**. It is now chosen in the list, and **Enter** once more plays from two [bars](words.md#bar) before it.

A small flag above the ruler marks each note. Click it to open the list. Notes stand by part of the song, in its order, and
what is done goes down. Tick the box of one when it is done, and its flag turns pale. Click the words to go to that place;
the words are then in the field above, or press **Delete** to remove it. The number on the list is how many are still open.
[To do: notes to yourself](app)

Notes are saved with the song and stay at their place when you insert or remove time before them. When you repeat a part, a note
stays in the first one. What your listeners write on [a page to listen](sharing.md) appears in the same list.
A template that keeps no clips keeps no notes either.

## Sing to a karaoke file

A `.kar` file is a [MIDI](words.md#midi) file with the words of the song. Drop it on the window or choose **Import › Import MIDI**. The notes become
tracks, and the words become the lyrics, line by line, with their times. Ordinary `.mid` files with words work the same way.
[Import MIDI](app)

- If the song has lyrics already, a preview shows what is in the file. The song keeps its own words unless you tick **Replace the words**.
- Some files have words but do not say where a line ends. Then lines end after about 40 letters or in a rest.
- If two singers have different words, both come in, in the order in which they are sung. When the singer changes, the line begins with the
  name, as in `Ada: Row home`.
- Old Japanese files in Shift-JIS are recognised, also as `.lrc`.
- **Save and send › Export MIDI** puts the words into the file of the whole song. A line without a time stays out.

## Words that are coloured as they are sung

Karaoke files, and `.lrc` files with a time before each word (`<00:12.34>`), have times for single words. Bloodline keeps them. The
**Large view** and the stage view colour each word when it begins. So do the video with the lyrics, the version to sing to and the
[page to listen](sharing.md). A line without such times looks the same from beginning to end.

- **LRC**, **VTT** and **Export MIDI** write the times of the words again.
- The words move with their line, also when you change the tempo or fit the song to a length.
- Change a word, and the others keep their times. **No time** takes them all away.

## Set the time of each word yourself

Click **Word times…** in the lyrics panel. It shows one line, and the voice below it. [Lyrics: Times of the words…](app)

1. Go to the first line with **←** and **→**, and play the song from a little before it.
2. Press **T**, or click **Tap**, as each word begins. The first word begins its line, and after the last one the next line follows.
   **Next word** always says which one it waits for.
3. If you slip, click **Back a line**. The song goes back to just before the line, and you tap it again. To rest, stop the song. Play
   it again and go on where you were.

One undo step takes back everything you tapped since you pressed Play.

- Each word is a block over the waveform that lasts until the next one begins. **Drag** the line where two words meet to correct it:
  one gets longer, the other shorter. It never passes the words beside it. You can also click a word, or choose it in the list, then
  click the waveform and press **←** or **→** to move it by 10 ms. The first word takes the beginning of its line along, and the other words stay.
- **Guess this line** and **Guess all lines** give you a start: they look where notes begin on the track beside **Voice**. This works
  best if the voice is alone on that track, and the lines need their times first. It is only a guess, so listen and correct it.
- A guessed word is pale until you move it or tap it. **Next guess →** and **← Guess** go from one to the next through the whole song.
  Click **It is right** to keep the time as it is and go on. Bloodline forgets which ones were guesses when you close the song.
- In Japanese and Chinese, each character counts as a word.
- When two singers overlap, the large view shows both lines. It can tell only from the times of the words, or if both lines begin together.

## Good to know

- `.lrc`, `.srt` and `.vtt` files must be in UTF-8, which nearly all programs write, or in Shift-JIS. Others are refused, and nothing changes.
- Lyrics are plain text. Bold or colours in a subtitle file show as the signs they are written with.
