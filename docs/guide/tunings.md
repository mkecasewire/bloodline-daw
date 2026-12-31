# Other tunings

[First song and guide index](README.md) · [Writing notes](notes.md) · [Instruments](instruments.md)

Most music divides the [octave](words.md#octave) into twelve equal steps. A song can use another tuning instead: pure
intervals, a historical temperament, quarter tones or a [scale](words.md#scale) from a file.

## Choose a tuning

![Press Ctrl+K, type tuning and choose Tuning of the song.](tunings.png)

1. [Tuning of the song…](app) opens the panel. **Ctrl+K** finds it too: type **tuning**. In the note editor you
   can also click the scale, such as **C major**, and then **Tuning…**.
2. Click a tuning. You hear it from the next note on, so you can try them while the song plays.
3. Just intonation and the ones below it are built up from one note. Choose the key of your song
   under **Begins on**, because [chords](words.md#chord) far away from that note can sound rough.

**Equal temperament** is the usual tuning. Undo also brings back the one before.

The tuning is part of the song. It is saved with it, and exports sound the same as the song.

| Tuning | What it is |
| --- | --- |
| Quarter tones, 19, 31 or 53 equal steps | More steps in an octave. Each key is one step, so an octave spans more keys than twelve. |
| Just intonation | Pure thirds and fifths around one note |
| Pythagorean | Pure fifths, with bright thirds |
| Quarter-comma meantone | Pure thirds in the common keys, as in Renaissance music |
| Werckmeister III, Kirnberger III, Vallotti | Every key can be used, and each has its own colour |

## Use a Scala file

Thousands of scales are free to download as `.scl` files. Choose **Scala file…** and pick one,
or drop it on the window. If it comes with a keyboard map, a `.kbm` file, take both files together.

Without a map, the scale begins on middle C, each key is one step, and the A above middle C has 440 [Hz](words.md#hz).
A map can say otherwise, and can leave keys out.

## Silent keys

A key that the tuning leaves out makes no sound. The note editor draws a line through its row and
shows notes on it in a pale colour. The same goes for keys too low or too high for the instruments.

## What does not follow the tuning

- Drums keep their sounds, and audio [clips](words.md#clip) stay as they are.
- VST3 [plugins](words.md#plugin) use their own tuning.
- [MIDI](words.md#midi) files and sheet music hold the keys, not the tuning.
- A [frozen](words.md#freeze) [track](words.md#track) plays live again after you change the tuning. Freeze it again if you need to.
