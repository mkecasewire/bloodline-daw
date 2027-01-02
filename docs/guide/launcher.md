# Launching loops

[First song and guide index](README.md) · [Time and tempo](time.md) · [Shortcuts](shortcuts.md)

The [launcher](words.md#launcher) is a [grid](words.md#grid) of [loops](words.md#loop), recorded or written as notes, that you can start and stop while the song plays. Try a different
drum loop on one [track](words.md#track) while the others follow the song. Click **Launch** at the top right or
press **G** to open it, and again to go back. In a narrow window choose **Play and write › Clip launcher** in the project menu.

![Click Launch between Export and the piano button above the tracks.](launcher.png)

Each column is a track. Each row is a set of loops that belong together, such as a verse.

## Play a set

Open **Finish and share › Set list…** from the project menu, or search for **Set list** with **Ctrl+K**.

1. Choose a saved song and press **Add song**. Use **Up** and **Down** to put the songs in order. Add a note for each one. The list stays in this browser. **Remove** only takes a song off the list.
2. Choose how each song comes in. **After the last sound** waits for the previous song and its [effects](words.md#effect) to finish. **On the next beat** cuts across to the next song when you give the cue.
3. To use a [MIDI](words.md#midi) pad or a pedal, choose **Assign Next to a pad or pedal** and press it. Choose **Stage view**. The first song loads. The [tempo](words.md#tempo) and key come from the saved song.
4. Press **Space**, your pad or your pedal to start. The view fills the window. It shows the song with its part, the [bars](words.md#bar) left, the [chord](words.md#chord) now and next, the words and the [beat](words.md#beat), and at the side the songs that come next. Before a song starts you see its name, tempo and key. Parts, chords and words show if the song has them, and their places stay the same in every song. While a song plays, the next one loads. Press again to queue it. A cue given during loading waits until the song is ready.
5. Use **Lock** to disable editing, closing and skipping during a show. You can still cue the next song. If a song fails to load, press **Retry** or **Skip**. The current song plays on. Use **Tab** and **Enter** for the buttons. Unlock before choosing **Stop and edit**.

The stage plays each saved [arrangement](words.md#arrangement) once. If you have only cells, capture your performance in the arrangement first. [Freeze](words.md#freeze) tracks with [plugins](words.md#plugin), record hardware instruments or use a saved [stereo](words.md#stereo) mix. Very large songs may need a stereo mix to fit in memory. The stage uses the songs and recordings in this browser. Open Bloodline once online to let it save the app for offline use.

## Read the song from across the room

Search for **Large view for the stage** with **Ctrl+K**, or choose it under **Row and track** in the menu of a cell. It fills the
window with what a player has to know: the present part and the next one, the bars left, the chord now and next, the lyrics if
there are some, the tempo and the beat. [Large view for the stage](app)

- The parts come from the [names on the ruler](song-parts.md) and the chords from the chord track.
- **Space** starts the song at the start marker. While it plays, **Space** goes on to the next part at once. The pad or pedal
  that you assigned in the set list does the same.
- **Esc** goes back to the song, which plays on. Nothing else can be moved while the view is open, and the screen stays awake.
- **Flash on the beat** turns the flash off. The numbers of the beats stay. With **Less motion** nothing flashes, and a fast song
  flashes only where a bar begins.

## Fill the grid

- Drag a file from **Project audio** onto a cell, or drop one from your computer. Beside the
  cells, it gets a new track or row.
- In the arrangement, right-click a [clip](words.md#clip) and choose **Edit › Copy to launcher**. The copy goes to the
  first free row of its track. **Edit › Copy linked to launcher** makes one that [changes together](arrangement.md) with the clip.
- Drag a clip from the arrangement onto the **Launch** button, or press **G** while you drag. The
  launcher opens, and you can drop the clip on a cell. This copies it, and works for audio and notes.
- To bring a cell into the song, drag it onto the **Launch** button and on to a track. You can also
  right-click it and choose **Use elsewhere › Copy to the song**, which puts it at the start marker.
- Copy one whole clip or cell with **Ctrl+C**, then switch views with **G**. Choose a cell or set the
  start marker on the destination track and press **Ctrl+V**. Keep the original until you paste.
- Press **Alt+M** to mute the selected cell or let it sound again.
- Drag a cell by its name to move it. Hold **Ctrl** to copy it.

Bloodline asks before it replaces a cell. **Undo** works here too.

To build a long set, fill one row and press **Ctrl+D**. The copy goes below it with all its cells, its tempo and what follows it,
so you only change what differs. **Edit › Duplicate row** in the menu of a cell does the same.

## Automate a cell

Open **Details…** on a cell. Click the control name to step through volume, [pan](words.md#pan), built-in device settings and [sends](words.md#send).
The arrow goes back. Draw points and curves as you would in the [song's automation lanes](automation.md).
Click **With cell** to give the lane its own length of one, two, four, eight or sixteen beats. Click again after
sixteen to follow the cell.

For a live take, turn on **Write**, launch the cell and move a control. Release it before changing cells.
The cell takes over only the controls it moves. Stop the cell or return to the song to hear the song's [automation](words.md#automation) again.
Copy a cell to the song or capture a performance to put its automation on the track. Copy a clip on that track back
to the launcher to take the automation over its length with it.

## Write notes in a cell

1. Double-click an empty cell on a track with an instrument. On any other track, right-click the
   cell and choose **Edit › New notes**; the track gets a [synth](words.md#synthesiser) if it has no instrument.
2. The note editor opens below the grid. Draw notes as you do for a [clip in the song](notes.md).
   You can go on while the cell plays.
3. A new cell lasts one bar. To make it longer, right-click it, choose **Details…** and then
   **1 bar**, **2 bars**, **4 bars** or **8 bars**.

Double-click the cell to open its notes again. It plays through the instrument and effects of its
track. When it stops or changes, held notes are let go.

## Shape the level of a loop

Right-click a recorded cell and choose **Details…**, then turn on **Level line**. The blue line works as
[in the song](arrangement.md): click to add a point, drag it up or down, and double-click it to remove it. Drag the round handle in the
middle of a line, or press **Ctrl+Up** and **Ctrl+Down** on its point, to bend it. Double-click the handle to make it straight. Every round of the loop plays the line from its beginning, and a change is heard at once. A clip that you copy to the launcher or back
into the song takes its line along.

## Change the notes of a cell

Right-click a cell of notes and point at **Notes**. The tools do what they do for a [clip in the song](notes.md), also while the cell plays:
the change is heard at the latest when the cell comes round again, and nothing stops.

- [**Quantise**](words.md#quantise), **Vary a little**, **Strum**, **Chord**, **Octave up**, **Octave down**, **Reverse**, **Twice as fast** and **Twice as slow**
  open the notes below the grid and show the result. Move its settings while you listen, then press **Apply**.
- **Add a fill…** is there for a cell of drums. **Listen** puts the fill into the cell and launches it if it does not play yet. The fill comes at
  its place in the round, so for one in the last bar you wait until then.
- The length of the cell stays. After **Twice as fast** the second half is silent: choose a shorter length in **Details…**.

One **Undo** takes a change back. To change only some notes, open the cell, select them and use **Change notes…** there.

## Change the sound of a cell

Right-click a cell of audio and point at **Sound**. The tools are those of a [clip in the song](arrangement.md): **Reverse**, **Effect…**,
**Clean up…**, **Normalise…**, **Correct pitch…**, **Remove silence at the ends**, **Make mono**, **Swap left and right**, **Remove offset** and
**Turn upside down…**.

- A cell that plays goes on at the same place in the new sound, with a very short fade, and nothing stops. One **Undo** takes it back
  in the same way.
- After **Remove silence at the ends** the cell is shorter. It finishes its round first.
- **Effect…** keeps the length of the cell. What rings on after its end, such as a long [reverb](words.md#reverb), is cut off.

The recording itself stays as it was, and so do other cells and clips that use it. For the other tools of a clip, copy the cell to the song,
use them there, and choose **Edit › Copy to launcher**.

## Swing a cell

Right-click a cell of notes and choose **Notes › Groove…**. The panel is the one for [note clips](groove.md). A cell that plays goes on and
takes the change at once. While the panel is open you can start and stop cells, and a click on the name of another cell of
notes takes its feel.

## Plugins

Cells play through the plugins of their track, instruments included. Bloodline prepares them
ahead, so a cell launches without a wait. Until then it says **Not ready**: a recording plays without
the plugins, and notes for a plugin instrument are silent. Changing a knob prepares the cells again.
Prepared cells are kept in this browser and also play without the companion app.

Plugins on groups, returns and the main track are heard with cells too, if the companion app runs. The sound then goes
through them as it plays, so a song with cells and such plugins starts about 20 ms later after you press Play, and twice that if a
group and the main track both have plugins. All tracks stay together. If a plugin answers too late, the song goes on without
it for a moment. Without the companion, these plugins are not heard while a cell plays.

## Frozen tracks

You can launch cells on a [frozen track](mixing.md) and edit them. The instrument and effects run from the launch
until **Back**, and then the track plays its frozen audio again. If a row has a row that follows it, all frozen tracks with
cells play live while something is launched.

## Follow the tempo

A loop plays at its own speed until you double-click it and choose **Follow**. It then lasts the same
number of beats at every tempo. **Clip tempo** is the tempo of its recording: Bloodline fills in the
one it recognised, and you can type another or **off**. [**Pitch**](words.md#pitch) raises or lowers the loop by up to
24 [semitones](words.md#semitone) and leaves its length alone.

A clip dragged between the song and the launcher keeps both. After a change, Bloodline prepares the
new sound. Until that is ready the loop stays on the beat but sounds higher or lower, and the bottom line
says so for the selected cell.

You can change the tempo while loops play. They go on from the same beat. The song can be up to four
times slower or faster than a loop that follows it.

## Play

1. Choose **Now**, **Beat** or **Bar** at the top. Loops wait for the next beat or bar, so they
   start in time.
2. Click **Go** on a cell, or on a row to start all of its cells together. If the song is
   stopped, this starts it.
3. The cell shows **Next** until it starts and **Live** while it plays. Click **Next** to cancel.
   A ring in a playing cell goes round with its loop. A waiting cell shows the beats until it starts.
4. **Stop** silences a track. **Back** returns it to the song at the current place. **All back**
   does that for every track.

A row leaves tracks without a cell alone. To make a row silence a track, right-click the empty
cell and choose **Edit › Insert stop**.

What plays has the full colour of its track, and the row it is in has a dark name. If that row is out of view, the bottom line
names it.

With the keyboard, **Shift+Down** launches the row below and **Shift+Up** the one above, so one key goes through a whole
set. **Page Down** and **Page Up** move through the rows without launching. A cell or a row that plays cannot be cleared or deleted
by a wrong key: stop it first. **Move the start marker to the beginning** leaves cells that play alone while the launcher is open.

**Space** stops the music and remembers it. The cells that ran show **Next** and wait. Press **Space** again and they start together
from their beginning, at the start marker. Tracks that you had stopped stay silent, and a row that had brought its tempo brings it
again. To leave a cell out, click its **Next**. **Stop grid** ends the waiting, and so does launching something else. A cell that
plays only while you hold it does not wait.

Moving the playhead returns every track to the song. An export contains the song without the launcher.

## Listen before the audience does

Choose a **Second output** for your headphones in **Preferences: Audio**. It can be other channels of the same audio device,
such as 3 and 4, or in Chrome and Edge another device. With an [ASIO driver](sound.md), it is another pair of the driver. The [metronome](words.md#metronome) then plays only there.

Right-click a cell and choose **Edit › Listen first**, or right-click a track and choose **Send and delay › Listen first**.
You hear it in your headphones and Main does not have it. Choose it again to let everybody hear it. Marked tracks show
headphones in the arrangement and **2nd out** in the launcher. The top line and the large view for the stage say how many are marked.

- Mark a group to hear all its tracks together with the effects and volume of the group. Sends from those tracks and the
  group go to your headphones through any returns they have to themselves.
- If the audience also uses a return, only their sends go through it. You hear your group without that return's effects.
- A copy of a marked track is marked too, and so is a loop that you keep from its **Looper**.
- A track marked on its own plays without its sends. You can also mark a return. When a cell that is not marked takes over
  on the same track, the notes and echoes of the marked one end at once, so that nobody else hears them.

With **The whole mix with them** you also hear Main in your headphones. Other channels of the same device are exactly in time.
Another device is a little late, so use it for listening and not for exact timing. If it goes away, Main plays on without
the click and the marked sounds.

This browser remembers the marks for each song, also after a reload or a crash. They are not in the file of the song, so mark
a guide track again on another computer. If the marks can't be read, a message says so, and a clock or timecode from another
device does not start the song until you press Play. While a second output is chosen, an export leaves the marked tracks out. It never has the metronome.

## Give a cell its own start

In **Details…**, open **Start / follow…**. Choose **Grid** for the setting at the top, **Now** for an immediate start,
or a step from a sixteenth note to eight bars. The setting applies when you start the cell by itself. Launching a row
still uses the grid.

- **Press once** starts the cell each time.
- **While held** plays until you release **Go**, the **L** key or the pad.
- **Toggle** alternates between starting and stopping.
- **Repeat held** restarts on the chosen step while held. With **Now**, it repeats in sixteenths.

Use **Go on where it would be** to keep your place when switching loops on a track. Under the follow actions,
**Play again** starts even a one-shot clip again. **Jump to row** and its − and + buttons choose a row by number,
including one across a gap.

## Record a loop

1. [Arm](recording.md) a track with **R** below its column. **Ctrl+click** arms another one beside it. Every empty cell of an armed track shows a round red button.
2. Press the button. Recording begins on the next bar, or as chosen at the top: **Beat**, or **Now**, which takes the next beat
   too. All armed tracks record into this row, sound and notes together. The other loops go on.
3. Press it again. It becomes a square while you record. The recording ends on the bar and goes on as a loop without a gap.

- Two people can record at once: give each keyboard [a track of its own](playing.md) and arm both. Each fills a cell in the row, and
  all cells begin together and have the same length.
- For a loop of 1, 2, 4 or 8 bars, choose that under **Length of a recording in the launcher** in the Recording panel. It then ends by itself.
- If the song is stopped, the first recording starts it, after the [count-in](words.md#count-in) you chose.
- Press too late, just before a bar, and one more bar is recorded.
- The [delay](words.md#latency) of your input is taken out, as in a [recording in the song](recording.md).
- If a cell of the row is taken, sound goes to the next free cell below. Notes are **added** to a cell that has some: play as many
  rounds as you like, and press again to stop. **Ctrl+Z** meanwhile takes back what you added. In the menu of the cell, choose **Record more notes**.
- **Esc** or a second press before it begins takes the recording back. **Ctrl+Z** takes back a finished one, all its tracks at once.
- If you stop the song, the recording stays, filled up to the next bar with silence.
- If the page closes in the middle, the recording comes back on a track of the song when you open it again.

The cell shows the last keys you played. Watch the notes grow in the editor below the launcher. The sustain pedal
extends each note until you lift your foot. Bend, modulation and pressure stay with the notes. When adding notes,
a new movement replaces the curve for that control. You can keep clips launched while you record with **Capture** afterwards.

## Launch with pads and number keys

While the launcher is open, **1** to **9** launch the first nine rows and **0** the tenth. Press **Shift+Page Down** for the next
ten rows and **Shift+Page Up** to go back. A small key beside each row shows its number. If you play with a box of pads, the
pads move along. With the piano panel open the number keys set how [held keys repeat](playing.md) instead.

A box with pads works too, and it goes on working while the launcher is closed.

1. Right-click a cell, choose **Edit › Assign to a controller…**, then **A whole box of pads: press its two corners**. The browser
   may ask whether it may use MIDI devices.
2. Press the lowest pad on the left, then the highest pad on the right. The pads now stand for a block of the grid.

Press the pad of an empty cell on an armed track to record on the next bar or beat. Its lamp shows that it
waits, and then that it records. Press again to cancel before the start or finish on the next bar or beat.

To assign one pad or button, choose something else from that list: this cell, this row, stopping this track, **Stop grid**,
**All back**, **Capture**, the buttons of the transport, or moving the pads. Then press the pad. A right click on **Capture**
or on a button of the transport opens the same list. **Esc** stops assigning.

For another eight by eight grid, choose [Launcher: Teach a box](app). Press the four corners once each,
starting at the bottom left, then bottom right, top right and top left. The numbers or channels must change by a
steady step along each row and column.

A frame shows up to eight rows and eight tracks. Click the name area of a cell to put the top left pad there.
Assign **Move the pads one row down** and the other directions to the arrow buttons of your box to move the frame.

The browser remembers the assignments. If MIDI permission still holds, the pads work when the page opens or when
you plug the box in later. If asked, open [Preferences: Controllers](app) and click **Connect** or **Try again**.

Dark is empty. On colour boxes a clip takes its own colour or the track's colour where possible. On RGB Launchpads
and APCs, yellow means waiting, green means playing and red means recording. On single-colour boxes, a filled pad
is dim and an active one is bright.

The numbers of the lamps come from the makers' documents for Launchpad X, the older Launchpad S, and APC40 in both kinds. Other
Launchpads, APC mini, APC Key 25, Fire, Push and boxes with 16 or 8 pads are expected to work the same way. No box has been
tried yet. Put a newer Launchpad in its **Programmer** mode first. If a box has another order, assign its pads one by one.

A pad that launches plays no note on the armed track.

## Let one follow the other

Cells and rows can change by themselves, exactly on the beat.

1. Right-click a cell and choose **What follows…**, or **Row and track › Next and tempo…** for the whole row.
2. Choose what comes: **Next** or **Previous** down or up the track, **First**, **Last**, **Other** for any other one by
   chance, or **Stop**. From the last, **Next** goes round to the first. An empty cell or a Stop ends the block.
3. With **−** and **+** choose after how many bars, or click **Rounds** to count how often the loop plays.
4. With a chance of 10 to 90% something else happens instead, such as playing on.

A small sign in the cell says what is set: "4 Next" is the next one after four bars, "2x Stop" a stop after two rounds, and
a question mark stands for chance. While it plays, the cell that comes next shows the bar on which it starts. **Go** and
**Stop** still work at any time and come first; the count then begins with the new cell. If the next cell is not ready, the
old one plays on.

**Jump to row** keeps its goal: move that row, and the jump goes with it. If you delete it, what would have jumped there plays on.

A row brings its whole next row, with its Stops and its tempo, if you started it with the row's own **Go**.

**Tempo of the row** changes the tempo when that row starts, on its beat, also when it comes by itself. A row without a tempo
leaves it as it is. While it differs from the song's tempo, tracks that would play the song are silent, and the bottom line
shows the tempo. Any **Back** returns to the song and its tempo. Loops that do not follow the tempo keep their speed.
Bloodline prepares cells with plugins at the tempo of the row and at changes in the song. The plugin receives that tempo too.
While **Not ready** shows, the previous cycle keeps its pitch. It may end early or be cut short at the next beat boundary.
Track volume follows the row's beats. The prepared cycles share 256 MB. Older sounds give way to those about to play.

If the [tempo of the song changes](time.md), loops that follow it change with the song and stay on its beats. With more than
four tempos in a song, recorded loops sound a little higher or lower at some of them.

## Fade between two sides

Put some tracks on side **A** and others on side **B**, and one wide [fader](words.md#fader) takes you from one to the other.

1. Click **AB** below a track, in the launcher or in the [mixer](words.md#mixer). It becomes **A**, then **B**, then **AB** again for neither. Groups and
   returns have the button in the mixer. For a narrow strip there, right-click it and choose **Send and delay › Crossfader side A** or
   **B**.
2. As soon as a track is on a side, the **Crossfader** lies below the tracks. Drag it, or click it and press the arrow keys. A
   double click brings it to the middle.
3. **A**, **Middle** and **B** bring it there at once. Choose **1** to **16** under **Beats** and they take that long, at the
   tempo of the song. A click on the fader stops it on the way.

- **Even** is as loud in the middle as at the ends, for tracks that differ. **Cut** leaves both sides full until just before the
  end, for quick changes. **Slow** is quieter in the middle, for tracks that are much alike.
- A track on neither side is always heard in full.
- A group takes all its tracks along, whatever side they are on themselves. The buttons of those tracks show its side.
- What a track sends before its fader is not faded.

Right-click the crossfader to show its automation lane, which lies with those of **Main**, to assign it to a controller, or to have
a macro move it. With **Write** on, your moves go into the lane while the song plays. The buttons are commands too:
search for "crossfader" with **Ctrl+K**, and give them keys under **Keyboard** in the preferences.

An export contains the crossfader. A frozen track is still faded by it.

## Capture a performance

**Capture** turns what you launch and what you play into ordinary clips in the song.

1. Click **Capture** at the top left of the grid, then **Go** or **Play**. You can also click it while cells play already: they are
   written from that place on. If the loop of the song is on, it is turned off, so that the performance goes straight on.
2. Launch, stop and bring back tracks as you like. To play along, [arm](recording.md) an instrument track first: the notes you
   play on it are written too.
3. Click **Capture** or **Stop** to end. The capture also ends if you move the playhead, change
   the tempo, turn on the loop or remove a cell that is playing.

While it runs, a picture below the grid shows the song that you are making: a line for each track, a block for each time it
played a cell, a thin line where you stopped it, and dots for the notes you played.

At the end a card says how long the performance is, which tracks are in it, where in the song it goes and what it would replace.
Choose **Add to song**, **Discard**, or **Not now** to decide later with the **Capture** button. If it replaces nothing, pressing
a pad for **Capture** once more adds it too. A performance that waits is not saved with the project.

Moves of the crossfader go into its automation lane, without turning on **Write**.

What cells and rows did by themselves is written down too. The tempo that a row brought becomes a change of the song's tempo, and
after it the song has its own tempo again. If something in the song cannot follow such a tempo, the clips come at that of the song, on
the same beats, and the bottom line says so.

Notes that you played over a cell of notes join its clips, and end where those end. Elsewhere on the track they get a clip of their
own. The wheels are not written: record them into a cell or into the song.

Clips land where you heard them, also through jumps and slides of the tempo. A repeating loop becomes one clip for each time it played,
and the last one is cut where it stopped. Only the time a track spent away from the song is
replaced; the rest stays. **Undo** takes the whole performance out again.

## Change several cells at once

1. Click a cell by its name, then hold **Shift** and click another one: all cells between them are chosen. **Ctrl+click** adds one
   or takes it out. With the keyboard, hold **Ctrl+Shift** and press the arrow keys, or **Shift** with **Left** and **Right**.
   **Shift+Up** and **Shift+Down** still launch a row.
2. Drag one of them by its name, and all of them move and keep their places to each other. Hold **Ctrl** to copy them. If one does not
   fit into the grid, nothing moves and the bottom line says why. Bloodline asks before it replaces other cells.
3. Press **Enter**, or right-click one of them and choose **Details…**. There you set the start, the length, how they start and what
   follows, the colour, and for recordings the volume, the tempo and stretching. What you change there changes all of them.
4. To change the key, choose the number of semitones beside [**Transpose**](words.md#transpose) and press the button. Drums and other sounds without a pitch
   stay as they are if there is something else among the cells. Recordings that stretch like **Tape** keep their pitch.

A box in **Details…** shows **different** while the cells differ. Type a start, a length or a tempo, and it holds for all of them. If one
of them cannot have it, such as a length that its recording does not reach, nothing changes and the bottom line names that cell. The volume
moves all recordings by the same step, so their balance stays. It stops when the loudest one is at the top.

With a finger, hold a cell for half a second to choose it, then tap others to add them or to take them out. Drag **Move** on one of
them to move them all, and tap **Ctrl** at the bottom first to copy. Hold a chosen cell to open the menu. A tap on an empty place ends it.

**Ctrl+C** copies the cells as a block, with their Stops, and **Ctrl+V** puts it with its top left corner on the chosen cell. If there are too
few rows, new ones are added. **Delete** empties all chosen cells. Each of these is one step for **Undo**. **Esc**, an arrow key or a click
chooses one cell again. Dragging to the **Launch** button takes only the cell under the pointer.

## Change a cell

Press **F2** to give the selected cell a name of its own. Double-click a row or track name to rename it.

Double-click a recorded loop, or right-click any cell and choose **Details…**. The picture shows the recording or the notes,
and the bright part is what the cell plays.

- Drag across the picture to choose a part, drag its edges to change it, or drag its middle to move it. It keeps to whole
  beats; hold **Alt** for any place.
- Click the picture and press the **left** and **right** arrow keys to move the part by a beat. With **Shift** they change its length.
- Or type **Start** and **Length** as bars, beats and sixteenths. The recording begins at 1.1.1, and 1.0.0 is one bar long.

If the cell is playing, it finishes its round and goes on with the new part, so you can try things without a gap.

There you also set volume, tempo and pitch, or play the cell once instead of repeating it. Right-click for more, such as
**Edit › Colour…** for a colour that differs from the track.

A sound from the **Sounds** list whose beats are known follows the song's tempo at once. For other files, press **Follow**.

A loop must last at least a sixteenth of a beat. If a slower tempo would make one shorter,
the tempo stays as it is and the bottom line tells you which loop is in the way.
