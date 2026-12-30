# Export a mix

[First song and guide index](README.md) · [Mixing](mixing.md) · [Saving and backups](storage.md)

1. Check **M** (mute) and **S** (solo) on each track. Soloing one track leaves the others
   out of the export.
2. Click **Export…** at the top right. In a narrow window, click the project name at the
   top left and choose **Export…**.
3. Choose the range, format and quality, then click **Export**. The first time, that is the whole song as
   a 24-bit WAV. Bloodline remembers what you chose.
4. Check your downloads for a file with the name of your song, or **Bloodline mix.wav** if it has none.
   Play it back before closing the song.

The whole song runs from the beginning of bar 1 to the end of the last clip, and on until its effects have
died away. **Loop** exports the loop and **Selection** the time or the clips you selected. The metronome stays out.

If the mix is too loud, Bloodline turns down the whole export to prevent distortion and
tells you by how much. If a file is missing, its clips will be silent. Check for warnings
even if the download succeeded. **Stop** ends an export without a file.

## Every track on its own

Choose **Every track on its own** to mix the song in another program or to work on it with someone else.
You get one ZIP with a WAV file for each track you can hear. All files start together and are equally long:
place them all at the same position.

- Each track has its instrument, effects, automation, level and pan, and what the effects of its groups do to it.
- A return, such as a reverb that several tracks share, gets a file of its own.
- Played together, the files are your mix before the volume and effects of **Main**. That isn't exact if a group
  of several tracks has an effect such as a compressor, which works on all of them together. The dialog and
  the text file in the ZIP tell you which groups.
- A track that ducks another through a sidechain does so in the files too, without being heard there.
- A VST3 plugin on a group is only in the file of that group, so turn on **Groups too** to get it.
- **Without effects** gives you the plain tracks and leaves the returns out. Plugins stay in, and so do the effects
  of frozen tracks.
- **Groups too** adds a file for each group, in a folder. It repeats what is in the track files, so use one or the other.

If a file would be too loud, all are turned down by the same amount. Choose **32-bit float** to avoid that. A ZIP
holds up to 4 GB.
