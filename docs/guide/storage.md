# Saving and backups

[First song and guide index](README.md) · [Files and formats](files.md) · [Export a mix](export.md)

**Save a copy before you start another song.** Bloodline keeps one current project
in this browser. To come back to it, open the same address in the same browser profile.

## Keep an editable copy

1. Open the project menu at the top left. Choose **Project › Rename** to give the song a name.
   Press **Enter**. Renaming alone does not make a copy.
2. Choose **Save a copy** or press **Ctrl+S**. Wait for the `.bloodline` download.
   Keep it somewhere safe. Each download captures the song as it was when you saved it.
3. To work on that copy, choose **Open file** or press **Ctrl+O**. Pick the file.
   If Bloodline asks to replace the current song, choose **Cancel** to back it up first.
   Choose **Open file** to go ahead.

The file keeps the arrangement, instruments, notes, mixer settings and the audio
the project uses. It leaves out unused recordings in **Project audio**. Keep the
originals too. Check for a warning about missing audio after saving or opening.
A missing recording cannot be included in the download.

**Open file** replaces the song. To bring in just a few tracks, see
[Swapping tracks](sharing.md). **New project** and **Load the demo song** also
replace the current song. Undo cannot bring it back, but **Earlier versions…** usually can.
If there are no tracks left,
Bloodline can clear the remaining audio without asking.

## Go back several undo steps

Rest the pointer on **Undo** or **Redo**, and the line at the bottom says what the button will do, for example "Undo: move 3 clips".

1. Press **Ctrl+K** and choose **Undo steps…**. The newest of the last hundred steps is at the top.
2. Rest the pointer on a step. A blue band shows where in the song it was.
3. Click the step you want to go back to. The later ones stay in the list, marked as undone, and a click
   on one goes forward again. They are gone when you next change something.

You cannot go back while you record. The steps are forgotten when you close the page or open another song.

## Go back to an earlier version

Bloodline keeps older versions of your work in this browser, about every ten minutes
while you make changes, and before you replace the song.

1. Open the project menu and choose **Project › Earlier versions…**.
2. Pick one by its time and size. **Restore** opens it. The song you have open is kept in the
   list too, so you can go back.
3. To keep a version for longer, type a **Version name** and click **Keep this version**.
   Versions without a name are thinned out as they get older.

Clearing site data erases these versions as well. They do not replace a saved copy.

## When something crashes

If the browser or the computer stops by itself, open Bloodline again at the same address.
The song comes back as it was a second or two before. A recording that was under way
comes back too, on the track **Rescued recording**, and played notes return to their own
track. A message says what was brought back. A file that was still coming in has to be
imported again.

When you close the tab, the browser asks first only if something isn't saved yet or while
you record.

## Check the browser save

Bloodline saves as you edit. Look beside the project name for **Saving**, then
**Saved**. Widen the window if needed. This status covers the browser copy.
To update your backup after more edits, choose **Save a copy** again.

- If you see **Not saved**, keep the page open. Save a copy and [export the mix](export.md)
  while you can.
- If Bloodline says another tab is open, work in the original tab. Changes in the
  second tab will not be saved there.
- Open **Preferences** from the project menu or the gear. Click **Files** to check
  the storage space the browser reports. If available, click **Ask the browser to keep them**
  to request protection when space runs low. The browser can refuse.

Clearing site data can erase both the song and its recordings, even after the
browser agrees to keep them.
