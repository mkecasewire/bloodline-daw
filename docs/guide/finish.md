# Finish a mix for release

[First song and guide index](README.md) · [Mixing](mixing.md) · [Export](export.md)

Finish a mix to even out its tone and adjust its loudness. You get a separate
[stereo](words.md#stereo) file as [WAV](words.md#wav), AIFF, FLAC or MP3, and as Opus or AAC if your browser can make them. The [tracks](words.md#track) in your project stay as they were.

![Finish for release in the Finish and share menu, below Match a song.](finish.png)

## Speech goals

In [Export](export.md), choose the whole song and click **For speech…**. The speech goal sets the
level of the exported mix. It leaves the project alone. **Podcast** aims for −16 [LUFS](words.md#lufs) in stereo and [**Mono**](words.md#mono)
combines the two sides and aims for −19 LUFS. Within half a LU counts as a match.

**Audiobook** aims for −20.5 [dB](words.md#db) RMS. The average must be between −23 and −18 dB RMS, [sample](words.md#sample) [peaks](words.md#peak) below
−3 dBFS and noise below −60 dB. The quietest 0.4 seconds with sound is an estimate of the noise.
Leave a pause with room tone. Bloodline checks the mix before encoding and reports whether it met the goal.
If peaks prevent enough [gain](words.md#gain), turn down the loudest words or try a [compressor](words.md#compressor).

## Choose a goal

Stop recording first. Click the project name at the top left and choose
**Finish and share › Finish for release…**. This works on the whole mix. Check for missing audio
before you start. Missing recordings will be silent in the file.

| Goal | At 100% Amount |
| --- | --- |
| **Streaming** | Aim for −14 LUFS with peaks up to −1 dBTP. |
| **Loud** | Aim for −10 LUFS with peaks up to −1 dBTP. |
| **Quiet** | Aim for −20 LUFS with peaks up to −2 dBTP. |
| **Keep level** | Keep the original loudness where possible and limit peaks to −1 dBTP. |

LUFS tells you how loud the song sounds overall. A less negative number means
a louder mix. True peak, in dBTP, estimates the highest level between samples too.

Pick **25%**, **50%**, **75%** or **100%** under **Amount**. A smaller amount
changes the tone less and goes part of the way towards the loudness goal.

## Compare and save

1. Click **Start**. Bloodline mixes the song, then works on the sound.
   **Stop** cancels the job. **Close** lets it carry on. Open the same menu
   command again to see the result.
2. Compare the loudness and true peak under **Before** and **After**.
   Click **Hear before** and **Hear after** to switch at the same point in the
   song. They start at the playback position and [loop](words.md#loop). Bloodline turns down
   the louder version for this comparison only.
3. Click **Stop listening** and choose a **Format**. **Title, artist, picture…** opens the same details as in
   [Export](export.md), and every format carries them.
4. Click the button that names the format, such as **Save WAV** or **Save MP3**. Look for your project name
   followed by **(finished)** in the download. You can save the same result in several formats.

WAV, AIFF and FLAC keep the sound without loss. Under **Bit depth**, stay with **24-bit** for a service that publishes your song. **16-bit**
is for a CD or a service that asks for it, and a little noise (dither) keeps its quietest moments smooth. An **MP3** is
smaller, and good for sending to friends. Compressing can lift single peaks above the limit of your goal. Bloodline
reads an MP3, Opus or AAC file back once, shows its loudness and peaks, and says in red if they are over the limit. A higher
**Bit rate** gets closer to it.

**Export** saves the mix without the finishing. Once you have finished a song, Export says so and has a button that leads back
here. It forgets that when you reload the page or open another song.

If you change the song, the result still belongs to the earlier mix.
**Change settings** discards that result so you can start again.
Save any version you want to keep before changing settings or leaving the page.

## Compare with the file you sent yesterday

Bloodline keeps the last three exports of the whole song in this browser, as small files. They do not go into the
song or its backups. All songs together keep up to 200 MB, and then the oldest exports go first. **Preferences › Files ›
Space…** counts them under **Kept for all songs**. An export of the loop, of parts or of single tracks is not kept.

1. Choose **Finish and share › Reference songs…** in the project menu. Under **Earlier exports of this song**, click
   the one to compare with, by its name and date.
2. Press **Play**, then **Q** to go from the mix as it is now to the export and back. Both play from the same place in
   the song. The louder one is turned down, within a few seconds of play, so that they are equally loud.
3. Click **Blind test…** to find out which you like without knowing which it is. **Q** goes from A to B. Click the
   better one five times. A and B are mixed up again each time, and only at the end you read which was which.
   Five times the same is a clear answer. Three or four times can be chance.

If you change the [tempo](words.md#tempo) or move the start of the song, the places no longer match. The list marks an export that
was made **at another tempo**. **Remove** deletes an export
from the browser, not from your downloads.

## If the mix misses the goal

A few loud hits can keep the whole mix below the goal. Turn those hits down
or try a [compressor](effects.md) on their track. A very short or quiet song
may only get its peaks limited.

Long songs need more memory. If Bloodline says the song won’t fit, the job
hasn’t started. You can still use [Export…](export.md).
