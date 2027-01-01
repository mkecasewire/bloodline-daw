# Writing notes

[First song and guide index](README.md) · [Play an instrument](playing.md) · [Shortcuts](shortcuts.md)

A **note clip** holds notes. Its [track](words.md#track)'s instrument makes the sound. Draw notes on the
[grid](words.md#grid), [record what you play](recording.md), or import a [MIDI](words.md#midi) file.

More about notes is on pages of its own: [Drums](drums.md), [Swing and groove](groove.md), [Effects on notes](note-effects.md),
[Chords of the song](chords.md) and [Sheet music](sheet-music.md).

## Make your first clip

1. Choose **Instrument track** below the tracks on the right, or press **Alt+Shift+T**.
   A [synth](words.md#synthesiser) opens at the bottom. [Pick a sound](instruments.md) or keep the one you have.
2. Double-click an empty spot on the track. The [clip](words.md#clip) starts at the beginning of
   that [bar](words.md#bar) or just after a clip in the way. It lasts one bar or stops at the next clip.
3. With **Draw** on, click in the grid to add a note. Drag to the right for a longer
   note. Higher notes are further up. Later notes are further right.
   Without a mouse, press **N** to add a note and the arrow keys to move it.
4. Press **Space** to listen. You can keep drawing during playback.

![Add an Instrument track below the track names, between Audio track and Return.](notes.png)

To start on a particular [beat](words.md#beat), right-click an empty spot and choose **New note clip**.
An audio track gets a synth if it needs one. Below the last track this adds a track
too. Groups and returns can't hold clips.

For a different length, drag across the time you want, then right-click inside it
and choose **New note clip**, at the top or under **Notes**. This replaces anything in that stretch of the first
selected track. **Ctrl+Z** undoes the change.

## Change notes

| To do this | Try this |
| --- | --- |
| Select notes | Click a note. Hold Shift to add or remove notes. With **Select** on, drag a box around them. |
| Add a note with Select on | Double-click an empty spot inside the clip. |
| Move notes | Drag a selected note. Hold Ctrl as you start dragging to make a copy. |
| Change length | Drag the right end of a note. |
| Play harder or softer | Drag a column up or down in the [**Velocity**](words.md#velocity) strip. |
| Make several louder bit by bit | Drag across the **Velocity** strip, starting beside a column. The columns follow the line. |
| Remove notes | Select them and press Delete or Backspace. |
| See more | Use **Zoom +** and **Zoom −**. Scroll with the wheel, use Shift+wheel to move sideways or Ctrl+wheel to zoom. |

With **Draw** on, dragging across the **Velocity** strip draws the columns by hand. If two or more notes are
selected, only those change.

Press **Shift+W** to see the whole clip again, or find [Show the whole clip](app) with **Ctrl+K**. A clip that was
whole in view stays so when you make it longer in the [arrangement](words.md#arrangement). If you repeat it there with
**Alt+Shift+drag**, the editor stays on it. Click a copy to open that one.

Drag beyond the edge to scroll as you work. Playback cuts a note short if it
reaches the clip boundary or another note of the same [pitch](words.md#pitch).

You hear a note while you draw, hold or drag it. Switch off **Hear** to write in silence. The
piano keys on the left always play, and you can slide along them.

## Write for a player

Open **Range** above the piano keys to see the usual and easy spans in sounding pitches.
**Automatic** tries the built-in instrument, then the track name. If neither gives a match,
choose a player yourself. Drum parts get no automatic marks. **Off** hides the marks.
The choice stays in the editor while you work on that track.

![The Range menu shows how many notes the player cannot reach and offers Next and Move an octave.](player-range.png)

The number beside **Range** counts warnings in the current clip. Pale keys and **!** on a note
show pitches outside the usual span. A **×** means the built-in sound is silent on that key.
Choose **Next** to visit the marked notes, silent ones first.

**Move an octave** moves each marked note up or down one octave if that brings it into range.
If two notes would overlap on the same key, the whole edit waits. Undo takes back the move.
The marks alone leave the music unchanged.

## Set the timing and key

Open the grid menu beside **Draw**. Choose quarters, eighths, sixteenths or
thirty-seconds. The two **triplet** choices divide a beat into three or six parts.
Choose **Off** to work freely, or hold **Alt** to ignore the grid during a drag.

[**Quantise**](words.md#quantise) moves the starts of selected notes towards the grid. With nothing
selected it works on the whole clip. Pick a grid first. Preview **50%**, **75%**
or **100%**. At 100% the starts land on the lines. Check whether any notes
would merge. If the clip has pitch bend, modulation or pressure, **With bends** moves those curves
with their notes. Choose **Apply** to keep the result or **Cancel** to go back.

Open **C major** to choose a root on the left or a [scale](words.md#scale) on the right. Reopen
the menu to change the other one. Either choice turns on **Scale**. Notes you
draw or move up and down follow that scale. Existing notes keep their pitches
until you move them. Click **Scale** again to turn it off.

## Give the song a key

[Key of the song…](app) sets one key for the whole song, so that you choose it only once. In the note editor, click the
scale, such as **C major**, and then **Key of the song…**.

1. If the song has notes already, up to three likely keys show at the top. Click one, or choose a root on the left and a
   scale on the right. Drums do not count for the suggestion.
2. Press the button **Use**, such as **Use F minor**.

The note editor, [Ideas](ideas.md), **Correct pitch…** and the built-in [loops](words.md#loop) then begin with this key. You can still choose
another one in each of them. That changes only that place, until the song gets a new key.

No note moves when you change the key. To take the notes along, press **Move the notes too…** before you close the window.
It says how many notes will change, and moves them by the shortest way. From major to minor, the third, sixth and seventh
become those of minor. Loops whose key is known, and that were in the old key, go along. Drums and other recordings stay as they are. A track counts as drums if it has the drum machine, or if its
name or that of its group says so, such as **Kick** or **Percussion**.

**No key** takes the key away. Undo brings back the one before.

## Enter exact values

Click a selected note's value on the left. Press **Enter** to accept it or **Esc** to
cancel. Double-clicking a note opens **Pitch**.

| Field | What to type |
| --- | --- |
| Pitch | A note name with its [octave](words.md#octave), such as `F#3`. The range is C-1 to G9. |
| Start | Bar, beat and sixteenth in the song. `2.1.1` starts bar 2. |
| Length | Bars, beats and sixteenths. `0.1.0` lasts one beat. |
| Velocity | A number from 1 to 127. Higher means a harder strike. |

With several notes selected, changing pitch or start moves them together.
Typing a length or velocity gives them all that value.

## Call the notes as you learned them

Open **Preferences › Appearance**. Beside **Names of notes**, choose one of three ways:

- **C D E** is the usual one, with B below C.
- **C D E, with H and B** is for Germany and its neighbours: H is the note below C, and B lies a half tone lower.
- **do re mi** goes from do to si.

Beside **Middle C**, choose whether that key is C3, C4 or C5, as in the other programs you use. The choice holds for the piano
keys, [chords](words.md#chord), the key of the song, grips, sheet music and the tuner. You also type names that way: with H and B chosen, `Bm7`
means the chord on B flat, and `sol#m7` works with do re mi. Black keys keep their sharps and flats. This guide says C D E.

Your song doesn't change, and saved files keep the usual names, because other programs read them. The list of undo steps does
so too.

## Stretch and shape notes by hand

Select two notes or more, with **Select** on. A frame appears around them, with a bar at its right
edge and a row of small buttons above. Point at one and the line at the bottom says what it does.
Esc during a drag puts everything back, and each drag is one step to undo.

| To do this | Try this |
| --- | --- |
| Play a phrase in half or twice the time | Drag the bar at the right edge. Hold Shift to keep the notes as long as they are, or Alt to ignore the grid. Bends, the modulation wheel and pressure stretch along. |
| Draw a crescendo | Drag the first button up, or down for softer and softer. |
| Swell in the middle, or come and go | Drag the second button, a curve, or the third, a wave. Drag the wave sideways for more waves. |
| Bring soft and loud notes together | Drag the fourth button down. Drag it up to push them further apart. |
| Split notes into equal parts | Drag the fifth button up. |
| Let each note last until the next | Click the sixth button. Drag it sideways for an overlap or a gap. |
| Make one note of several | Click the last button. It joins notes of one pitch that touch. |

The same tools are in the third column of **Change notes…**, with numbers to type. That is also the way with the keyboard,
or for a single note. [Stretch notes…](app) [Split notes…](app)

## See only the keys you use

**Fold** leaves out the keys that no open note clip uses, so a melody over four octaves fits in view. With
**Scale** on, a second click on it shows all keys of the scale. The next click shows every key again.

- On a kit, **Fold** shows only the drums of this kit and the keys that have notes. A drum machine opens folded.
- Rows carry the names of the drums: on the drum instruments, a percussion sound of Bloodsynth, a kit of your own recordings and a
  drum kit of a [SoundFont](words.md#soundfont), which has the General MIDI names. A name that you typed always wins.
- Notes move up and down from row to row. To write on a key without a row, switch **Fold** off,
  or type its name in **Pitch**.
- A row whose last note is gone stays until you click on another row.
- Bloodline remembers the choice for each track until you close the page or open another song.

## Name the keys

A drum [plugin](words.md#plugin) or an orchestra library has a different sound on every key. **Double-click a key** of the piano on the left
to give it a name, or use [Name the keys…](app). A list opens with that key ready to type. Press Enter when you are done.

- **Use list** starts from the General MIDI drums, an empty list, or one that you kept. **Keep list** saves it in this browser for your next song.
- **Open file…** reads a plain text file with one key to a line, such as `36 Kick`. Lines that make no sense are left out, and Bloodline says how many. **Save file** writes such a file.
- **Fold** also shows the named keys. A long enough note shows the name of its key.
- With a kick and a snare among the names, the track counts as a drum kit: **Steps** opens for it, and exported sheet music writes
  its notes as drums, with your names.
- The names belong to the instrument of the track and are saved with the song. Another instrument starts without names.

Tick **Key switch** for a key that chooses how the instrument plays, such as legato or short notes. Notes on it lie in a row
of their own at the bottom. They stay on their key when you [transpose](words.md#transpose), change or move notes to another key, and stay
in time when you quantise or choose a [groove](words.md#groove), so they still come before the notes they are for. Drag one to put it on another key switch.

## Say how each note is played

An orchestra library plays long, short or plucked notes, and changes when it gets a key switch or a controller. A **playing style** is a name for one
of these ways. You give it to a note, and Bloodline sends the switch in front of it. This works for [plugins](words.md#plugin), SFZ files with playing styles of their
own, and synths outside the computer.

1. Open the notes and choose [Playing styles…](app). An SFZ file fills the list by itself. If you marked key switches, press **From the key
   switches**. Otherwise press **Add a style**, type its name and choose the key or the controller that the manual of the library gives for it.
2. Press **Apply**. Notes without a style get the first one of the list.
3. Below the piano, click **Velocity** and choose **Playing styles**. Each style has a row. Drag along a row, and the notes above it get
   that style. With several notes selected, only those change.

- Right-click a note to choose from the list, or press **Ctrl+K** and type the name of the style. **None of its own** takes the style away.
- A long enough note shows a short form of its style.
- Click the name of a style beside its row to hear the last note in it. Keys that you play then have this style too, until you press another key switch.
- Notes that start together have one style, unless each style has a [MIDI](words.md#midi) channel of its own. The lower note decides. The others get a red mark, and a sentence says why.
- **Turn written key switches into styles** takes the key switches out of the notes of the track and gives the notes behind them that style.
  **Write the styles as key switches** does the reverse.
- Tick **While recording, key switches choose the style** to play key switches without writing them as notes.
- Programs and channels work only for synths outside the computer.
- To use keys, give one to **Give the notes playing style 1** to **9** in **Preferences › Keyboard**.

## Step by step

With playback stopped, turn on **Step by step** in the note editor header to write notes one
grid step at a time. When the grid is **Off**, each step is a sixteenth note.

- Play single notes or chords on a MIDI keyboard or with the computer keys. You can press the
  keys of a chord one at a time; Bloodline writes the whole chord with each note's velocity
  once you let go, then moves the marker on by one step.
- Press **0** (**Rest**) to leave a step empty and move forward.
- Press **I** (**Tie**) to lengthen the previous step's notes by one step.
- Press **B** (**Back**) to move back one step and remove the notes that start there.

At the end of an arrangement clip, the clip grows by one bar if there is room. If another clip
is in the way, or you are editing a [launcher](words.md#launcher) clip, Step by step stops and tells you.

Each step counts as one undo step (**Ctrl+Z**). Step by step ends when you turn it off, start
playback, or close the editor.

## Copy between clips

1. Select notes and press **Ctrl+C** to copy or **Ctrl+X** to cut.
2. Right-click the destination clip and choose **Notes › Edit notes**. Click the ruler
   over the notes where the first copied note should go.
3. Press **Ctrl+V**. During playback the paste follows the playhead instead.

If that point is outside the clip or out of view, the paste starts at the first grid
line in view. Pasting replaces notes of the same pitch at the same start. Notes
that would start past the end stay out. Editing a copied clip leaves the original alone.

## Arpeggiate, strum and vary

1. Select notes, or none for all notes of the clip, and choose **Change notes…**.
2. Pick a change. On the left are the plain ones, such as **Octave up**, **Twice as slow**, **Reverse**
   and **Strum**. In the middle are [effects](words.md#effect) such as [**Arpeggiator**](words.md#arpeggiator), **Chord** and **Note echo**.
3. The new notes show at once. Press **Space** to hear them with the song.
4. Drag the settings on the left, or press the arrow keys on them. Double-click one to reset it.
5. Choose **Apply** or press **Enter** to keep the notes, or **Cancel** or **Esc** to bring back the
   old ones. **Undo** takes back an applied change in one step.

Notes that would lie outside the clip or the keyboard are left out, and the panel says how many.
**Vary a little** uses the same chances for the same **Seed**; change it for another version.

To have all notes of a track fit the chords of the song while it plays, use the effect
**Follow the chords**. See [Chords of the song](chords.md).

## Write a second voice

1. Select the notes of a melody, or none for the whole clip, and choose **Change notes…**, then **Second voice**.
   [Write a second voice…](app)
2. Drag **Place** to put it **Above** or **Below** the melody. **Slow line** holds notes of the chords, and **Bass line** moves
   from chord to chord. It keeps to thirds and sixths near the melody; **Wide** puts it further away.
3. Press **Space** to hear it with the song. Click **Another** for a different one; drag **Try** back to find an earlier one.
4. Choose **Apply**. The new notes come selected, so you can go on with them.

The voice keeps to the [chords of the song](chords.md). Where there are none, it keeps to the key of the song, or to the key that the
melody seems to have. **New voices** writes up to three at once, for a choir or strings. Of notes that start together, the
highest one counts as the melody. Switch on **On a new track** to have the voices below on a track of their own, with the
same instrument and effects. Notes that you did not select stay as they are, and the voices keep off their keys while they sound.
For a cell of the launcher they always stay in the cell.

## Bend notes and add vibrato

1. Click **Velocity** at the left of the strip under the notes. Choose **Pitch bend**, **Modulation** or **Pressure**.
2. Click to add points and drag them. The middle of **Pitch bend** is in tune, the top is as far up
   as the wheel bends and the bottom as far down: two [semitones](words.md#semitone), unless you click **±2 st** at the left and
   [choose more](playing.md). More **Modulation** means more vibrato, and what
   **Pressure** does is [up to the instrument](playing.md).
3. To correct a bend that went too far, drag its point back, or select it and type a value at the lower left.
   **Delete** removes the selected points.
4. Drag the round handle in the middle of a line to [bend it](automation.md). Double-click the handle to make it straight.
5. To use a curve again, select its time and press **Ctrl+C**. Open another clip, choose a strip and press
   **Ctrl+V**. It goes to the start marker if that lies in the clip, or else to the clip's beginning.

Press **D** to draw freely and **V** to go back to points. **Shift+drag** selects time, and **Alt** ignores the
grid. What you recorded with the wheels or the pressure of a keyboard shows here too. The curves stay with the clip when you
move, cut or copy it, and clips in the launcher play theirs as well.

## Bend one note on its own

A slide of one note in a chord, or a bass note that glides into the next:

1. Click in the note grid and press **P**, or choose **Change notes…**, then **Draw pitch**.
2. Drag from a note to draw its pitch. The line goes up and down with the rows of the grid, up to 48 semitones either way.
   **Shift+drag** draws a straight line. Lines hold on to the semitones; **Alt** lets go of them.
3. Press **P** or **V** when you are done.

To let a note glide into the next one, select it and choose **Change notes…**, then **Slide to next note**. With several notes selected, each slides
to the next of them. **Straighten pitch** takes the lines away. The lines stay with their notes when you move or copy them.

Almost every instrument plays these lines. The organ, the Bass line, Bloodsynth, drums, transitions, SF2 and SFZ instruments and plugins bend all
their notes together and leave the lines silent, and so do tracks with effects on notes. The line at the bottom says so.

## Let notes play by chance

1. Click **Velocity** at the left of the strip under the notes and choose **Chance**.
2. Drag a column down. At 50% the note plays in about half the rounds. You can also type the value on the left.
   In the grid such a note is only filled as high as its chance.
3. For a strength that varies, choose **Velocity range** and drag from a note's velocity to where it may go.
   Each round takes one in between.
4. For a hi-hat that changes, choose **Chance** again, select a few notes and click **Play only one**. Exactly one
   of them plays in each round, the likelier ones more often. They get a small mark in the grid. Click the button
   again to part them.

The notes are thrown again each time the loop goes round, in every copy of the clip, and each time a clip in the
launcher starts over. From the start, a song always plays the same, and an export sounds like the first time through. If
you don't like what came, click **New throw** beside the strip.

On a track with effects on notes or a plugin instrument, every round of the loop plays the same notes. **Change notes…**
turns notes into ones that always play if you choose an effect such as **Arpeggiator**. MIDI files and sheet music get the notes with a
chance above 50% and the likeliest of each group.

## See the other parts

**Other parts** shows the notes of the other tracks behind yours, in the colours of their tracks. Use
it to write a bass line against the chords. You cannot select or change them by accident.

- The arrow beside it lists the tracks with notes at this time. Click a coloured box to show or hide
  that track, or click a name to go over to its notes.
- If the other parts are higher or lower than what you see, scroll up or down.

## Edit several clips together

A chord part and its bass line often belong together. Ctrl+click the name strips of several note clips, on one track or on
several, and press **Enter** or right-click and choose **Notes › Edit notes**. All of them open, each in its own colour, at
their place in the song.

- **Clips in view** lists them. The lit one is active: new notes go there, and its notes are solid while the others are
  faint. Click another name, or a note of that clip, to make it active. **more clips** goes through a long list.
- **Shift+click**, a box or **Ctrl+A** selects notes of all clips. Move them, copy them, delete them, quantise them, or change their
  length and velocity: every clip changes, and one **Ctrl+Z** takes it all back. Notes stop at the ends of their clips.
- Copied notes go back into the clips they came from, at the start marker. If one of those is not open, all go
  into the active clip.
- With **Draw** on, you can write over the notes of a clip on another track.
- **Ctrl+Left** and **Ctrl+Right** go from note to note through all clips. A screen reader says which clip a note is in.
- [Linked copies](arrangement.md) change together. Only one of them shows what is selected.

- **Change notes…** takes the selected notes of all clips, and you hear all of them before you choose **Apply**. Each clip is
  changed for itself: an arpeggio starts anew in each, and **Reverse** turns each around on its own.
  A **Second voice** set to **On a new track** gets one new track for each track with a melody.
- With nothing selected, the buttons say **Quantise all** and **Change all…** and take every note
  that shows in the open clips. If two linked copies show different takes, both takes change. Takes that do not show stay as they are.
- **Play only one** makes one group in each clip that has two or more selected notes.
- The strip under the notes shows the velocities, chances, bends and pressure of the other clips fainter. Draw where another clip
  lies, and that one becomes active. A stroke with nothing selected goes on through the clips of the track.
- Clips on a [frozen track](mixing.md) stay as they are, and the line at the bottom names the track.

**Draw pitch**, **Slide to next note** and **Straighten pitch** work on the active clip.

## Find wrong notes

Imported and recorded notes often hold mistakes that are hard to see. Right-click a note clip and choose
**Notes › Check the notes…**, or find it with **Ctrl+K**. Choose **Clip**, **Track** or **Song** at the top.

| Kind | What it lists |
| --- | --- |
| Doubles | Two notes on one key at almost the same time |
| Overlaps on one key | A note that still sounds when the next one on its key begins |
| Tiny notes | Notes shorter than 15 ms, but not drums |
| Without a sound | Notes on keys that the instrument, or the tuning of the song, leaves silent |
| Nearly silent | A velocity of 5 or less |
| Off the beat | A few notes beside the beat, where nearly all others are on it |
| Outside key or chord | Notes outside the key of the song, or long ones that rub against its [chord](chords.md) |

Click a kind, then a note. The note editor opens at that note and plays it.

**Repair** takes out doubles and tiny notes and ends overlaps, all in one undo step. The other kinds are only
shown, because they can be right. Choose **Is meant so** for those, and they stay out of the list while the clip is open.

## Turn a recording into notes

1. Trim the recording to the part you want. Right-click that audio clip and choose
   **Notes › Turn into notes…**.
2. Keep **On the grid** off to preserve the timing. Turn it on to move the starts
   of notes to the arrangement grid. If the grid is off or **Adaptive**, this uses sixteenth notes.
3. Choose **Melody** for a single voice or instrument, or **Drums** for a beat.
   Click **Stop** to cancel while Bloodline listens.

The new track appears just below the recording, with a Synth or Drum machine. Its
note clip covers the same time as the audio and opens for editing. **Undo** removes
the new track and notes together. The recording stays in place.

A clear tune with one note at a time works best. Several notes sounding together
can confuse the pitch detector. If nothing is found, try a clearer section with
less background sound.

## Switch panels

**+ New note clip** starts a clip at the marker if there's room. You can also
right-click a track name and choose **New note clip** there.

Use **Clip** for clip details, **Instrument** for the sound and **Effects** for
the effect chain. **Notes** takes you back to the grid. **Close** or **Esc**
closes the editor. Double-click the clip to open it again.

## Make it taller

Drag the strip with **Notes** and **Close** up or down. Double-click a free place on it to make the
note editor as tall as it gets, and again for the normal height. The browser remembers it.

## Work with MIDI files

Choose **Import › Import MIDI** in the project menu to place notes at the start marker,
or [drop a MIDI file](import.md) on the timeline. Each imported part starts on
its own track at about −6 [dB](words.md#db). Double-click a clip to edit the notes.

Choose **Save and send › Export MIDI** in the project menu for the whole song.
To [export just one part](export.md), right-click a track name or selected note clips.
