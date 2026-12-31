# Put together an album

[First song and guide index](README.md) · [Finish for release](finish.md) · [Export](export.md)

Open the project menu and choose **Finish and share › Put together an album…**. [Put together an album…](app)
The list, cover and [WAV](words.md#wav) files stay in this browser. Nothing changes in the songs.

1. Pick a saved song and choose **Add song**, or use **Add WAVs** to bring in finished [mono](words.md#mono) or [stereo](words.md#stereo) files.
   A saved song uses its latest saved version each time. For live [plugins](words.md#plugin) or [clips](words.md#clip) that still need stretching,
   [export a WAV first](export.md). If a recording is missing, put it back before exporting the album.
2. Use the arrows to put the songs in order. Set **Pause** or **Blend** and the number of seconds after each
   song, up to 30. A pause of zero puts them back to back. Choose **Listen** to hear the change or **Stop** to end it.
3. Choose **Measure** to see loudness before and after, and the highest true [peak](words.md#peak). **Even out** aims for
   −16 [LUFS](words.md#lufs). It raises a quiet song by at most 6 [dB](words.md#db). Use **Trim** to keep a song a little quieter or louder.
   The peak limit of −1.1 dBTP takes priority, even with **Even out** off.
4. Edit the titles. Fill in the album, artist and year and choose a cover once for all files. [Track](words.md#track) numbers follow the order.
   The ISRC, the composer and the other details come from **Credits…** and **Details…** of each song, so fill them in there
   first. The list shows the ISRC below the title. If you leave the artist or the year of
   the album empty, each file takes those of its song.
5. Choose WAV, FLAC or MP3 and **Download ZIP**. You get numbered stereo files at 48 kHz, WAV and FLAC with 24 bits, MP3 at 256 kbps. A pause ends the
   preceding file. A blend starts the next one. Play them without added gaps to hear the joins as you set them.

**Include one long WAV and cue sheet** adds both to the ZIP. Keep the two together when you unpack it.
Cue times use the nearest 1/75 of a second. The audio joins use the nearest [sample](words.md#sample).
If the ZIP would exceed 4 GB, try FLAC or MP3 without the long WAV.

The album works through one song at a time. **Stop** cancels the whole job. The list stays ready to try again.

## Mix songs into a set

An album keeps its songs apart. In a set for a party or a stream, each song runs into the next in time.
Open the project menu and choose **Save and send**, then [Mix songs into a set…](app).

1. Choose a saved song and **Add song**, or use **Add files** for finished WAV, FLAC or MP3 files. For a file, Bloodline
   finds the [tempo](words.md#tempo), the key and the first [bar](words.md#bar). Correct **Tempo** and **First bar (s)** if the join sounds out of step.
2. Put the songs in order with the arrows. A line below a song says when its key does not go together with that of the next,
   when the tempos lie far apart, or when the tempo of a file moves. **Bars** says where a song ends: use fewer to leave it earlier.
3. Choose how each song joins the next, over 8, 16 or 32 bars. **Blend** fades one song into the other. **Bass swap** keeps both
   songs loud for most of the join. **Cut** ends one song and begins the next on the bar.
4. **Hear** plays one join, from four bars before it.
5. **Open as a new song** gives you a song with a clip for each song, on two tracks. The tempo, the fades and the [automation](words.md#automation) of
   the basses can all be changed, and the song that was open stays in **Songs**. **Download file and list** gives you a ZIP
   with a 24-bit WAV and a list of the titles and the times at which they begin.

In a blend and a bass swap the bass of the new song waits until the middle, and then takes over from the other one.
Both songs play at the tempo of the first during the join. Afterwards the new one slides to its own. After a cut it keeps
the tempo of the song before for as many bars as you chose. As soon as a song has reached its own tempo, you hear it as it was
made, without any stretching. That is why it has two clips in the new song, with a short [crossfade](words.md#crossfade) between them.

Songs are evened out to about −16 LUFS, and a [limiter](words.md#limiter) at −1 dB on Main catches the peaks where two of them play. A saved song may
change its tempo and its [time signature](words.md#time-signature), but not where it joins another one or slides to its own tempo. Where two songs meet,
they need bars of the same length. A finished file needs one tempo from beginning to end. As for an album, export a song
with live plugins or stretched clips as a WAV first. A set of more than 90 minutes can only be downloaded, not opened as a song.
