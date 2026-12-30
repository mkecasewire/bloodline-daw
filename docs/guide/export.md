# Export a mix or MIDI file

[Your first song](README.md) · [Mixing](mixing.md) · [Finish for release](finish.md)

## Make a WAV to play anywhere

1. Check **M** for mute and **S** for solo on each track. Clear any solos you no longer want.
2. Click **Export WAV** at the top right. In a narrow window, click the project name at the top left and choose **Export WAV**.
3. Find **Bloodline mix.wav** in your downloads. Give it a name you recognise and listen to it before closing the song.

The file is stereo, 24-bit, at the sample rate used for playback. It starts at bar 1,
including any silence you left there. Bloodline removes the extra delay that effects
add at the start. The mix runs to the end of the arrangement and lets
effects ring out. Selecting clips or turning on the loop does not shorten the file.
The metronome stays out of the mix.

Bloodline turns down the whole export if the peak would distort. A message tells you
by how much. Missing recordings are silent, so check warnings even if the download
succeeded. For more control over loudness, choose **Finish for release…**.

## Keep parts separate

For separate WAVs, solo the track you want and export. Rename the download.
Clear the solo before choosing another track. Leave the clips in place so the files
line up at bar 1. To keep editable tracks together, [send a tracks file](sharing.md).
To keep the entire project, [save a copy](storage.md).

## Take notes to another program

Choose **Export MIDI** from the menu for what you want to keep.

| Open this menu | What you get |
| --- | --- |
| Project name | **Bloodline song.mid** with the song's note parts |
| Arrow by a track with notes | **Bloodline track.mid** with one track at its place in the song |
| Right-click selected note clips | **Bloodline clips.mid** with the selection starting at the beginning of the file |

MIDI carries notes, their timing and how hard they play. It includes the tempo and meter.
It does not contain recordings, instrument sounds or effects. Muting a track does not
remove its notes from a MIDI export. Drum tracks use channel 10. With many parts,
tracks can share a channel and overlapping notes of the same pitch may be shortened.
