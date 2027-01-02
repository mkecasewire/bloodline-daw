# Sheet music

[First song and guide index](README.md) · [Writing notes](notes.md) · [Lyrics](lyrics.md)

## Read and print sheet music

Choose **Save and send › Show as sheet music** in the project menu. If the song is playing, a blue strip marks the
current [bar](words.md#bar). Choose **Full score** or a single part, pick A4 or Letter and zoom in to read. The song
keeps the paper. The zoom only changes the screen.
**Print…** and **Save as PDF…** open the browser's print dialog. Choose your printer or the PDF destination there.

Piano, harp, organ and other wide parts use two staves joined by a brace. Middle C and higher notes
go above, lower notes below. A run can cross by a note or two without changing staff. Name a section
with a marker, such as Verse or Chorus, to print its name in a box above the first staff.

Bloodline shows the written notes, the [tempo](words.md#tempo) and its changes, lyrics, simple [chord](words.md#chord) names and [dynamics](words.md#dynamics). Chord names are guesses from notes struck
together on a staff. Dense passages can crowd the page. Use the MusicXML file below to refine the layout in a notation editor.

## Write a recorded riff as tablature

Right-click one audio clip and choose **Notes › Write as tablature…**. Use a clear single line of guitar or bass.
Bloodline listens as it does for **Turn into notes**, then looks for a comfortable position across the whole phrase.
Choose a tuning, adjust individual strings or set the capo. Fret numbers count from the capo.

Click a number to move it to another string. The other notes adapt, even on the next page. **Free strings** lets
Bloodline choose again. Changing tuning or capo also clears fixed strings. A cross (×) marks a note that cannot fit.
A bend (b), slide (`/` or `\`) or pull-off (p) is a guess from pitch movement and the strength of neighbouring notes.

Choose **View and print** or **Save MusicXML** before closing. This leaves your recording and song unchanged.
If you chose strings by hand, **Esc** and **Close** ask once before they drop them.
When some notes cannot fit, the sheet keeps the ordinary notes above the tablature.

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
**Both**, **Drums**, **Violin** or **Bass**. The small pictures show two bars of each, and the first bars of your
track change at once. Close the panel and choose another track to set up a whole band. These choices
are kept with the song. They also apply when you export selected clips.

- For ordinary notes, choose how the instrument sounds. Bloodline suggests a setting from the
  instrument or track name. Choose **Sounds as written** for the same pitch as the recording,
  **In B flat** for clarinet or trumpet, **In E flat** for alto saxophone or **In F** for horn.
  Notes and key signatures change together. A horn playing concert C reads G.
- **Octave lower** suits bass and guitar. The player reads one octave above the sound.
  **Octave higher** suits piccolo.
- Turn on **Concert pitch for all tracks** for the conductor. Turn it off to return to the players’
  settings. These choices affect the pages and MusicXML, leaving playback unchanged.
- **Notes** picks the clef by the instrument and its notes, and gives a piano two staves. **Violin** and **Bass** write
  everything on one staff with that clef, also for a piano.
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
