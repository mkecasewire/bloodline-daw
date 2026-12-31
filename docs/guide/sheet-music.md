# Sheet music

[First song and guide index](README.md) · [Writing notes](notes.md) · [Lyrics](lyrics.md)

## Read and print sheet music

Choose **Save and send › Show as sheet music** in the project menu. If the song is playing, a blue strip marks the
current [bar](words.md#bar). Choose **Full score** or a single part, pick A4 or Letter and zoom in to read. The song
keeps the paper. The zoom only changes the screen.
**Print…** and **Save as PDF…** open the browser's print dialog. Choose your printer or the PDF destination there.

Bloodline shows the written notes, lyrics, simple [chord](words.md#chord) names and [dynamics](words.md#dynamics). Chord names are guesses from notes struck
together on a staff. Dense passages can crowd the page. Use the MusicXML file below to refine the layout in a notation editor.

## Save notes as sheet music

Bloodline can save notes as a `.musicxml` file (MusicXML 4.0) that notation programs such as MuseScore,
Dorico, Finale or Sibelius can open.

- Click the project name at the top left and choose **Save and send › Export sheet music** to save the whole song, with each
  [track](words.md#track) that has notes as a part.
- Open a track's menu and choose **Export › Export sheet music** to save that track on its own.
- Select one or more note [clips](words.md#clip), right-click them and choose **Notes › Export sheet music** to save just those clips.

The file carries the name of the song, its [tempo](words.md#tempo) and [time signature](words.md#time-signature), and writes drum tracks on a percussion
staff. After saving, the status bar tells you which key signature was chosen and whether any timing or
voices were simplified. If there are no notes to export, the status bar says so and no file is saved.

Open the track menu and choose **Export › Sheet music settings…** to choose **Notes**, **Tablature**,
**Both** or **Drums**. Close the panel and choose another track to set up a whole band. These choices
are kept with the song. They also apply when you export selected clips.

- For tablature choose a six- or seven-string guitar, drop D, or a four- or five-string bass. The
  strings run from low to high. Use **+** and **−** to tune each one by [semitones](words.md#semitone). Bloodline tries
  open strings and nearby frets, up to fret 24. The status bar names pitches it could not fit.
  Choose **Both** to keep the full notes above the tablature.
- **Drums** puts the kick low on the staff, with crosses for cymbals. Use the General [MIDI](words.md#midi) drum keys.
- **Chord names for the song** puts the chords that Bloodline finds in the notes above the first staff.
  This switch affects the whole export.
- If the notepad holds just the words of the song, turn on **Use the notepad as lyrics here** on one
  track. Each new note or chord gets the next word, starting at the beginning of the export. Leave this
  off to keep your notes to yourself.
