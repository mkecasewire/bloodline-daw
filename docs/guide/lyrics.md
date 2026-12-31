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
time of a line away. While you type in the field, **T** is a letter, so use the button or click outside first.

## The lane under the ruler

The lane shows each line from where it begins to where the next one does. Click a line to go there, drag it to move its
beginning, and double-click it to change its words. Lines stay on the grid unless you hold **Alt**, and between their neighbours. **Hide**
at the left puts the lane away, and the words stay in the song. [Lyrics: Show or hide the lane](app)

While the lane shows, the lines also lie over the picture of a recording that you select, so you can see which word is where.

Lines move along when you insert, remove or repeat time. They stay on their beat when you change the tempo.

## Sing from the screen

Click **Large view**. It shows the present line in large letters and the next one below it, big enough to read from where the
microphone stands. Open the [recording panel](recording.md) first if you want its buttons to stay in view. The large view goes on
during a take, but words and times cannot be changed until you stop. Press **Esc** or **Close the large view** to go back.
[Lyrics: Large view for singing](app)

## Open and save files

**Import…** opens an `.lrc` or `.srt` file, and you can drop one on the window too. It takes the place of the lyrics in
the song, and **Undo** brings the old ones back. Karaoke files come in [with their notes](#sing-to-a-karaoke-file). The buttons beside **Save as** make a file. They are also in the **Export…** window.

| File | What it is for |
| --- | --- |
| **LRC** | Music players that show the words. Lines without a time stay in it, without one. |
| **SRT** | Subtitles for a video. Only lines with a time are in it. If the song has a [video](files.md), times count from its first picture. |
| **Text** | Reading and playing along. The [chords of the song](chords.md) stand above the words, about where they change. |

## Sing to a karaoke file

A `.kar` file is a MIDI file with the words of the song. Drop it on the window or choose **Import › Import MIDI**. The notes become
tracks, and the words become the lyrics, line by line, with their times. Ordinary `.mid` files with words work the same way.
[Import MIDI](app)

- If the song has lyrics already, a preview shows what is in the file. The song keeps its own words unless you tick **Replace the words**.
- Some files have words but do not say where a line ends. Then lines end after about 40 letters or in a rest.
- If a file has other words for a second singer, you get those of the part that has the most. The line at the bottom says so.
- **Save and send › Export MIDI** puts the words into the file of the whole song. A line without a time stays out.

## Good to know

- Times belong to whole lines. A file with a time for every single word opens, but those times stay in the text as they are.
- `.lrc` and `.srt` files must be in UTF-8, which nearly all programs write. Others are refused, and nothing changes.
- Lyrics are plain text. Bold or colours in a subtitle file show as the signs they are written with.
