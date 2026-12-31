# Sound problems

[First song and guide index](README.md) · [Mixing](mixing.md) · [Recording](recording.md)

## Nothing plays

Bloodline looks for the reason and says it. The line goes away by itself as soon as the sound runs.

At the top of the page, about the computer and the browser:

| What it says | Good to know |
| --- | --- |
| The browser holds the sound back until you click. Click the page. | Browsers want one click or key press on a page before it makes a sound. |
| This computer has no sound output. Plug in headphones or speakers, and the sound starts by itself. | It takes a few seconds. After half a minute without sound the song has stopped: press **Play** again. |
| The sound does not start. Another program may be using the sound device. Close that program, then press Play again. | Some music programs keep the device for themselves. |
| The sound stands still, and Bloodline is trying to start it again. If it stays silent, close other programs that use the sound device. | The sound ran before. After a short break the song goes on by itself. |

If the output that you chose is gone, a line begins with its name: “… is not available, so the sound goes to this
computer's default output. It goes back when the device returns.” Until then you can choose another one, as below.

At the bottom left, about the song, when you press **Play**:

- The song is empty. Add a clip to hear something.
- Nothing plays after this place. Click the ruler above a clip, then press Play.
- The loop has no clips in it. Move it over a clip, or press Ctrl+L to turn it off.
- The tracks that play from here are on the silent side of the crossfader. Move it in the mixer to hear them.
- The tracks that play from here are muted. Click a highlighted M to hear one.
- Only soloed tracks are heard, and none of them plays from here. Click Clear solo above the tracks.
- The Main slider is at Off. Raise it to hear the song.

If none of these shows, look at the meters.

**Sound off** at the bottom right can be normal when you first open the page.
Click the numbered ruler above a clip, then click the **Play** triangle. Look
for **Sound on** and a moving red line. This playhead can carry on past the last
clip in silence.

While the line crosses a clip, check the pairs of vertical meters on the right.

| What you see | What to try |
| --- | --- |
| The **Main** meters move but you hear nothing | Check the tab's mute setting, your device volume and the output below. |
| Track meters move but **Main** stays dark | Raise the **Main** slider from **Off**. Check the level of any group the track plays through. |
| A track says **Muted** | Click its highlighted **M**. Soloing a muted track leaves it muted. |
| A track says **Silent** | Click **Clear solo** above the tracks. Check the **M** button on the group too. |
| Just one clip is quiet | Click its name strip. If **Gain** reads **Off**, enter `0` and press **Enter**. |
| A note clip is quiet | Check the track's [instrument](instruments.md). For drums, use notes from C2 to D♯3. |

## When the sound breaks up

Press **Play**, then choose **Finish and share** › [What is heavy?](app) in the project menu.
You can also click the message about fewer voices or effects being turned off.

- **Engine** shows how much of the last second went into making sound. At 100% the engine used all the time it had.
- **Gaps** counts the times the browser ran out of sound since Play, if the browser reports them. The last three
  times are in seconds of the song, near where the panel noticed a change. Several gaps can arrive in one report.
  Gaps while the panel was closed count too, but their times are unknown.
- **Effects** compares built-in effects on your computer. A background worker runs the same test sound through each
  effect with your settings. The panel shows the total time for a block of 128 frames and each effect’s share of that
  time. **Tracks** adds the shares for each track. A group shows only its own effects.
- You see **estimated shares** until the comparison finishes, or if the browser cannot run it. The live **Engine** reading
  includes other work too. The comparison leaves out frozen tracks, instruments, plugins and effects on notes. What
  each effect costs during the song can change with the sound, sidechains, automation and automatic overload protection.

**Freeze** plays a recording of the track. **Turn off** keeps the effect settings. For a Clipper at 8x, **Use 4x**
asks for less oversampling. These changes also affect the export. **Undo** reverses the last change to the song.

## Choose where sound goes

![The gear to the right of the question mark opens Preferences.](sound.png)

Click the gear at the top right, or choose **Preferences** in the project menu.
Under **Audio**, choose a device or **The computer's default output**.

If you see **Show my devices**, click it and allow the browser to use the microphone
to list devices. Bloodline releases that microphone access straight away. If the
browser can't switch outputs, use your computer's sound settings instead.

Not every browser lets a page choose the output. Preferences says so then, and the sound goes to the device
chosen in your computer's sound settings.

## Repair a click by drawing

For one click that **Tidy a voice…** and **Clean up…** did not find. Click the clip at the fault, right-click it and
choose **Takes › Draw the wave…**. [Draw the wave…](app)

1. Click on the fault in the picture. The view goes close enough to show every sample as a dot. Move with the wheel or the arrow keys,
   zoom with **Ctrl** and the wheel, and make a quiet wave taller with **Height**.
2. Choose **Select**, drag over the click and press **Smooth**. It calculates up to 20 ms from the wave on both sides, so the
   place joins without an edge. Select all of the click, but not much more. Without a pointer, the arrow keys on the picture move the
   place and **Shift** with them changes its length. Zoom in for finer steps.
3. Or choose **Pencil** and drag to draw the samples yourself. Only the samples you go over change. If the view is too far away, the
   line below the picture says how close to go, and one click goes there.
4. **Both sides** changes left and right together: the pencil gives them the same wave, and Smooth works out each from its own sound.
   With **One side**, only the one you draw or select on changes.
5. **Before** and **After** play half a second on both sides of the last change. **Apply** puts a new recording in the clip, as one step.

The original recording stays in the project, and other clips that use it stay as they are. If the clip has linked copies, **Apply**
makes it independent of them in the same step. The picture shows the recording
without the level, fades, tempo and pitch of the clip.

## Play hand percussion

Open **Play and write** in the project menu and choose [Percussion beats](app). Type a name or use the arrow keys, then press **Enter**. Bloodline adds a track with a drum kit and one cycle of notes at the start marker. **Undo** takes the track back out.

- Try **Maqsum**, **Saidi** or **Malfuf** for the contrast between low and high strokes on a darbuka. **Samai thaqil** and **Curcuna** use ten eighth notes.
- Try **Dadra**, **Rupak** or **Teentaal** for tabla. Each counted pulse takes one eighth note here. Listen for the low drum dropping away in the lighter groups.
- **Son clave** and **Rumba clave** run for two bars. In 3-2 the three strokes come first. In 2-3 they come second. **Agbadza bell** has seven strokes over twelve pulses.

At the beginning of an empty arrangement the song takes the beat’s meter. In an existing arrangement the notes keep their timing and your bar lines stay where they are. Repeat the clip to hear how the end leads into the next cycle.

To play your own part, search for **Use drum kit** with **Ctrl+K**. The kits include **Djembe and dunun**, **Tabla pair**, **Gankogui and axatse** and **Claves and wood**. In **Built-in sounds**, search for an instrument like **conga**. The soft, regular and strong hits have different tone and attack. Put them on separate pads or layers.

## Find a sound by typing

Press **Ctrl+K** and type a word such as **lead**, **warm** or the name of an instrument. Below the commands, tracks, clips and files
stand up to eight sounds, with the instrument of each beside its name. Your own sounds from **My sounds** are among them.

- **Enter** or a click puts the sound on the chosen instrument track. If you changed the settings there or put in files, you
  hear the new sound first and are asked before anything is lost.
- If no instrument track is chosen, the sound comes on a new track. **Undo** takes the whole step back.
- The last line, such as **All sounds with "lead"…**, opens **Find a sound** with your word typed in, so that you can
  hear one after another. Read more in [Instruments](instruments.md).

## Save your own sounds

Turn the knobs of an instrument or effect and its sound is called **Modified**. To use it in
other songs, click that name and choose **Save sound…**. Type a name and press **Enter**. Your
sounds come first in the same list. The recordings of an instrument are kept too.

To keep all effects of a track together, open **FX**, click **Chains** and choose
**Save chain…**. Choosing a chain replaces the effects on the track. **Undo** brings them back.
Below your own chains stand the [ready ones](mixing.md) that come with Bloodline.

Open [My sounds…](app) from the same lists or with **Ctrl+K**. Click a star to keep a favourite.
The star works in **My sounds**, the Sounds list and **Find a sound**. Stars you gave in either
list are kept. **Favourites** in My sounds also shows built-in sounds you starred in the finder.
With an instrument open, click one to try it. Click its star to remove it from both lists.

Choose **Rename** to change the name, group or search words. **Replace** keeps
these details while updating the sound. Search for several words together, or choose **Favourites**.
Sort by **Name**, **Date** (most recently added first) or **Group**.

From **Sounds › My sounds** on the left, drag a sound onto a track, between tracks to make a new
one, or onto a launcher column to change the sound of that track. Motions that followed a track
start off. To use them, select the sound in [My sounds…](app), click **Follow** until it names the
source in this song, then click **Use** with the destination instrument or effects open.

If a saved macro would take over a setting from another macro, choose **Replace macros** to
allow it. In the finder you can hear the change before deciding. **Cancel** leaves the song
alone. **Undo** restores the old sound and its macro assignments together.

Tick several sounds to group or delete them together. Ticks stay when you change pages or search.
Your sounds live in this browser, so clearing site data erases them. To keep a copy, tick the sounds you want and
click **Save 2 to a file…**, or however many you ticked. With nothing ticked, all of them go
into one file. Their recordings are always included.

Click **Add from a file…** or drop the file on the page to bring sounds back, or to use them on
another computer. A list shows what is inside. Click **Listen** to hear one, untick what you do
not want and click **Add**. A sound marked **join details** adds its groups, search words and
star to the copy you have. Untick it to keep your details as they are. Identical copies start
unticked. If you deliberately tick one, or a different sound has the same name, the new copy gets a number.

## Playable loops

Click **Sounds** beside **Project audio**, then **Playable loops**. Or press **Ctrl+K** and type **Playable loops**.
Try typing `house` in **Find sounds** for a bass, chords, an arpeggio and drums that go together.

- Click one and press **Play preview**. It repeats for two bars at the tempo of the song. The pitches fit the key
  of the song, or C major if you haven't chosen one. **Key of the loops** changes the root. Drums keep their pads.
- Drag it below the tracks for a new track with its own instrument and effect. Double-click a note clip to
  [change the notes](notes.md). Click the little keys on the track to [change the sound](instruments.md).
- Drag it onto a track with an instrument to use the notes with that sound instead. As with other clips, it
  replaces what it covers. **Undo** takes back the whole drop.
- You can also drop it into an empty cell of the [launcher](launcher.md). To keep a loop as audio instead of
  notes, [bounce it in place](mixing.md).

## Play a clip as an instrument

Right-click an audio clip and choose **Sound › Play as instrument**. A new track below plays that part of
the recording with the **Sampler**, and the computer keyboard plays it at once. **Esc** gives the
keys back. If the clip holds one clear pitch, the keys are in tune with your song. If not, C4
plays the clip as recorded and the panel says so. Turn **Root** and **Tune** to correct it by ear.

**Sound › Put on a drum pad…** puts the clip on the next free pad of a drum machine. You can also drag
a clip by its name onto an open sampler or onto a pad.

## Turn a loop into a new beat

Right-click an audio clip and choose **Sound › New beat from this loop…**. The upper waveform shows where
the loop is cut, the lower one the new beat. Cut at the **Hits**, or on a grid for a loop without
clear hits.

- **How far** says how much the beat may differ from the loop. **A little** leaves the hits on the beat alone.
- **Density** leaves hits out or repeats some.
- **Fill at the end** makes the last beats busier.
- **Another one** makes a new beat, and **Previous** goes back. The same number with the same choices
  always gives the same beat, so you can note the number down.

**Hear before** and **Hear after** repeat the loop in your song. **Use this beat** puts it there as
ordinary clips, in place of the loop or on a new track below. On a new track both play together.
**Undo** takes it back.

## A recording is missing

A waveform can still be visible when the recording is missing. If you have a
[project copy](storage.md) with the audio, save your current work before opening it.
Otherwise, [import](files.md) the original recording again and rebuild the affected
clips. Check the result before exporting.

## The sound breaks up

If you see red marks on the **Main** meters, turn down **Main** and replay the
passage. If a click always occurs at a cut, try a short [fade](arrangement.md)
on that edge. If the problem is in a new take, check the [input level](recording.md)
and keep the page in view while recording.
