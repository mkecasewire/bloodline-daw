# Time and tempo

[First song and guide index](README.md) · [The arrangement](arrangement.md) · [Shortcuts](shortcuts.md)

## Match the beat

Click the number beside **Tap**, type a [tempo](words.md#tempo) from 20 to 400 [beats](words.md#beat) per minute
([BPM](words.md#bpm)) and press **Enter**. Or click **Tap** on each beat. Bloodline starts
averaging the gaps on the second tap. One **Undo** takes back a series of taps.

![Tap sits between the tempo and the time signature. Click it once on each beat.](time.png)

Click **4/4** to choose another [time signature](words.md#time-signature), such as **3/4**, **6/8** or **7/8**. For any other, click
the last line of the list and type 1 to 16 over 2, 4, 8 or 16, such as `11/8`.
The tempo always counts quarter notes, so a [bar](words.md#bar) of 7/8 is as long as three and a half of its beats.

In eighths and sixteenths the [metronome](words.md#metronome) clicks on every note, louder where a group begins: 6/8 in two, 9/8 in
three, 12/8 in four and 7/8 as 2+2+3. To group the notes another way, type the groups, such as `3+2+2/8`.

Click the metronome beside it for a steady click during playback.

Right-click the metronome to change how it sounds, also while the song plays:

- The dots of the bar light with the click. A strong beat is a darker dot.
- Drag its **level**, from 24 [dB](words.md#db) softer to 12 dB louder. Double-click it for the usual level.
- Choose **Click**, **Wood** or **Beep**. Point at a sound to hear it. The first beat of a bar is always higher.
- Add softer clicks between the beats: **Eighths**, **Triplets** or **Sixteenths**.
- **When it is on** is **Always**, **Recording** (only while you record) or **Count-in only**.

These choices stay on this computer and hold for every song. The metronome is never in
an export.

If the song has no [clips](words.md#clip) and the tempo is 120 BPM, importing audio can set
the tempo to the one Bloodline hears. Check the message at the bottom.
If the guess is wrong, **Undo** once to restore 120 and keep the clip.

Select the clip's name strip. If Bloodline found a tempo, look at the bottom left.
Click **÷2** if the estimate is twice as fast as the music, or **×2** if it's half
as fast. When the project and file tempos match, both change together.
Otherwise, click **Use** beside the file tempo to set the project to it.

Note clips follow the beat. Audio clips keep their starting beats and play at their
recorded speed, unless you turn on **Follow tempo**. So slowing the tempo can leave gaps
between copies, and speeding it up can make them overlap.

## Make a recording follow the tempo

Select an audio clip and click **Follow tempo** at the bottom. The clip now keeps its length in
bars when you change the tempo of the song. To choose how it sounds, right-click one or more selected
audio clips and open **Stretch**. In the [launcher](words.md#launcher), open **Details…** on the cell.

- **Full** suits mixes and [chords](words.md#chord). Older songs keep this setting.
- **Drums** cuts and joins the sound between hits to keep the [attacks](words.md#attack) sharp.
- **Voice** moves the [pitch](words.md#pitch) of a single sung line while keeping the resonances of the singer's voice.
- **Tape** makes the pitch follow the speed. Double the speed to hear it an [octave](words.md#octave) higher.
  Your separate **Pitch** setting takes [effect](words.md#effect) again when you switch away from **Tape**.

Bloodline suggests a setting for new recordings from the file name and the shape of the [waveform](words.md#waveform).
You can change it at any time. **Tempo and pitch…** and **Fit to the song** use that choice too.

The fields under an audio clip work as follows.

- **Clip tempo** is the tempo of the recording. Correct it if the clip drifts.
- **Pitch** moves the clip up or down in [semitones](words.md#semitone).
- Dashes under the name of a clip mean that Bloodline is still stretching it. Until then you
  hear it in time, but higher or lower than it should be. The bottom line counts the clips that are left.
- Bloodline stretches what plays next from the playhead first, and a long recording sounds right there
  before the rest of it is done. Of a long recording it stretches only the parts that your clips play.
- An export waits for the clips you can hear. Stretched sound is kept with the song in this browser.
- A clip can play from a quarter of its speed to four times as fast. Bloodline refuses a
  song tempo beyond that.

To change a clip just once, right-click it. **Stretch › Tempo and pitch…** makes a new recording with
the tempo, length or pitch you type. **Fit to the song** does this in one step if Bloodline
knows the tempo of the recording. Neither follows later changes.

## Move one hit

Select a recording and double-click in the large waveform below the [tracks](words.md#track). A mark appears
at the nearest clear hit. If Bloodline finds none, it uses the place you clicked.
Drag the mark to move the hit. Hold **Alt** to move it without snapping.
Double-click a mark to remove it. **Undo** takes back one edit.

A mark divides the recording into two clips. Dragging it changes the speed on both sides
while keeping the outside ends in place. Each piece needs a steady tempo from 20 to 400 BPM
and a speed from a quarter to four times the recorded speed. To copy the whole passage,
select all its pieces. Contiguous pieces from the same recording in a Live set can work too.

Search for **Edit beat marks** to show existing joins. Choose **50%** to move the clear hits
in the selected piece halfway to the [grid](words.md#grid) or **100%** to move them all the way.
The button before them chooses the grid, from **1/2** to **1/16**, whatever the zoom is.
If two hits would land together, use a finer grid. Click **Done** to return to the usual waveform.
These controls are for unlinked audio clips without takes.

## Change the tempo within a song

Right-click the numbered ruler where the change should come and choose **Tempo and time
signature…**, then **Change the tempo at…**, and type the new tempo. It holds until the next change. For a gradual change, open
the same menu and choose **Glide to** with the new tempo: the tempo then moves there in a straight line from
the change before.

The same menu sets the **time signature** from that bar on, also between 4/4 and 7/8.

Each change has a flag at the bottom, beside **Main**. Click it to go there and open the
menu, which also removes it. The tempo and **4/4** at the top always show and edit what
holds at the start marker. With the keyboard, open **4/4** and choose **Change within the song…**.

Clips that follow the tempo go along with every change, also a gradual one. They stay in one piece, keep their pitch and
have every beat in its place, as do [loops](words.md#loop) in the [clip launcher](launcher.md). Clips that an older version cut where the tempo changes stay
as they are and sound the same.

When the [video](files.md) strip shows, changing the tempo keeps the start marker at the same picture.
The lines you draw on the track made by **Sound on a track** also keep their place in the film.
Automation on other tracks keeps its beats. Unfreeze the video sound track first if it is frozen.

**Starts at** moves the whole sound with the video even after you reopen the song. In older songs, the link
was lost when you closed the song. **Next cut in the video** waits while Bloodline looks beyond the pictures
in view and goes to the next cut as soon as it finds it.

## Begin with another bar than bar 1

If a pickup, a count or the sound of a film comes first, the music may begin in bar 3 while everybody else calls it bar 1. Right-click
the numbered ruler in that bar and choose [Call this bar 1](app). The bars before it are then 0, -1 and so on.

Nothing moves. Only the numbers are different: in the ruler, the display at the top, the fields for a start or an end,
your notes and the bars on [sheet music](sheet-music.md). They hold where you type, too: `bar 1` goes to the new bar 1, and
`bar -1` goes to the second bar before it. If you put in or take out time further ahead, bar 1 goes along with the music.

To count from the beginning again, choose the same line in the first bar of the song.

- **Sheet music** of the song or a track begins with bar 1, or with the bar of the first note if that comes earlier, as an upbeat does.
  Sheet music of **selected clips** begins with bar 1.
- A **REAPER project** keeps the numbers.
- **Ableton Live**, **DAWproject** and **MIDI files** have no place for the number, so other programs count from the beginning. The file
  has a marker called **Bar 1** instead, and after the export Bloodline says which bar your bar 1 is there. When you open such a file as
  a new song in Bloodline, bar 1 is in its place again.
- In the launcher, the start of a cell is a place in its recording and still counts from 1.

If the song [has a video](files.md), the menu of the ruler also has **Time begins at 00:00:00:00…**. Click it and type the time at
the start of the song, such as `10:00:00:00`. The clock beside the pictures and the ruler with **Time** then count from there, and so do
times with frames that you type. If the ruler shows timecode, that counts from the start chosen in **Preferences › Sync**.

## Make a live recording keep time

A recording played without a click speeds up and slows down. Right-click its clip and choose
**Stretch › Beats…**. After a moment the beats show as lines over the waveform. Red lines begin a bar.

- If the lines are twice too close or too far apart, click **Half as fast** or **Twice as fast**.
- Drag a line that is off the beat to its place. The lines beside it follow, up to the next one
  you have set yourself. Click an empty place to add a beat, and double-click a line to remove it.
  Click **+** to see closer.
- If a bar begins on another line, click that line and then **A bar begins here**.
- **Beats in a bar** takes 2 to 7. Click a line first to change it only from that bar on.
- **Hear clicks** plays the recording with a click on every beat, a higher one where a bar begins.
- **Undo** and **Redo** in the panel take back your corrections. The song stays as it is until
  **Apply** or a button with **tempo** in its name.
- Your corrections stay with the recording, also when you close the panel and in the saved song. Every clip of the
  same recording shows them, and a piece of it shows its part. **Find again** forgets them and looks for the beats anew.
- Beats that are very fast or slow can be set too, down to 20 a minute. The lines beside them follow in the same way.
- **Tempo from this recording** lets the song follow the player: the recording stays as it is, and the song gets as many
  tempo changes as it takes to keep every beat in its place. For a part of it, click its first line and then
  hold **Shift** and click its last. Before and after, the song keeps its own tempo.
- **Straighten with bars** also gives the song the bars of the recording when you straighten it, such as 4/4 and 3/4 in turn.
  You can press it once you have said how the bars go. **Tempo from this recording** does that by itself.
- **Use this tempo** sets the song to the average tempo and moves the clip onto a bar.
- **Straighten** makes a new recording whose beats keep the song’s tempo. The pitch stays.
  Compare **Before** and **After**, then click **Apply**. **Undo** in the bar at the top brings the old one back.

For a live take, click **Use this tempo** first and then **Straighten**: that changes the sound least.

## Start and stop

The top display shows bar, beat and sixteenth, then minutes and seconds, with the
length of the song (and the selected range, when there is one) underneath.
`2.1.1` is the start of bar 2. In 6/8 or 7/8 the middle number counts the eighths. Click the numbered ruler to set the start marker,
or click the display itself and type `2:14`, `134 s`, `bar 33` or `33.2` to jump
there. The same works in the command search (**Ctrl+K**, e.g. `go to 2:14`).
During playback, the jump moves there straight away.

- **Play** or **Space** starts at the marker. Press **Space** again to pause.
- **Shift+Space** continues from where you paused.
- **Stop** is the square. It returns to the marker. **Home** moves the marker
  to the beginning.

## Choose a grid

Click **Grid**. **Adaptive** changes the spacing as you zoom. Choose **1 bar**
for downbeats. **1/2**, **1/4**, **1/8** and **1/16** give two beats, one beat,
half a beat and a quarter of a beat. In a bar of 7/8 the lines begin again with each bar. While the ruler shows minutes and seconds
(**Time** or **Both**), **1 second** is also available to snap to whole seconds.
**Off** removes the grid.

With **Snap** on, the marker and selection follow the grid. A clip can also
snap to another clip's edge or the marker. Turn **Snap** off to move freely,
or hold **Alt** while moving or trimming a clip.

## Repeat a passage

Drag across a waveform, right-click the selection and choose **Time › Loop selection**.
For whole clips, select their name strips first. The loop spans the selection
and switches on. This plays the passage again without making copies.

Drag either end of the loop strip above the ruler to resize it. Drag the middle
to move it. The curved arrows beside **Stop** turn looping on or off. Start
before the loop ends to hear it repeat. Starting beyond the end plays straight on.

## Follow playback

Widen the window if needed. Click the right arrow just after the time display.

- **Follow by pages** moves on when the red line leaves the view.
- **Centre the playhead** scrolls the music past the middle of the screen.
- **Turn follow off** keeps the view still.

Scrolling or zooming by hand can pause following. Choose a follow mode again
to bring it back.
