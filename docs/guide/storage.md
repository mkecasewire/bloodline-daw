# Saving and backups

[First song and guide index](README.md) · [Files and formats](files.md) · [Export a mix](export.md)

**Bloodline keeps your songs in this browser. Clearing site data can erase them
and their audio.** Return to the same address in the same browser profile to pick up
where you left off.

## Several songs

Open the project menu and choose **Project › Songs…** to see every song with its length and size.
**Open** switches to one, and Bloodline saves the song you leave. **Copy** makes a second one to
try things on, with all its earlier versions. Both songs share their recordings, so a copy takes little
space, and deleting one never takes a recording that the other still needs. **Delete…** asks first, and you can't undo it. The song you used last opens by itself.

![Open Project and choose Songs, just below Rename.](storage.png)

**New project**, **Project › Load the demo song**, **Open file** and the imports from Ableton and REAPER
start a new song. The one you had open stays in the list. While the new song is being made, a small window says so and nothing
can be changed, so that no work ends up in the wrong song. Press **Cancel** to go on with the open one.

## Put your songs in order

The buttons above the list in **Songs…** sort it by **Last change**, **Name**, **Length** (longest first) or **Tempo** (slowest first).

- **Folders** stand on the left. Drag a song onto one by its picture or name, or click **Move…** and then the folder. A song lies in
  one folder at most. **New folder…** makes one. Choose a folder to see only its songs, to give it a new name or to take it
  away. Its songs then stay, in no folder.
- **A mark** says how far a song is. Click **No mark** beside it for **Sketch**, again for **In work** and **Finished**. The buttons
  at the top right show only the songs with one mark.
- **▶** plays a song without opening it: its last export if this browser kept one, otherwise the first 20 seconds. Plugins are
  silent in those. Click again to stop.

A backup of all songs takes folders and marks along, but not an empty folder. Copies in a folder of your computer go into a
folder of the same name there.

## Try a variant

Try a new [chorus](words.md#chorus) without losing the first one. Choose **Project › Earlier versions…** and click **Try a variant…**,
or click **Variants** at the top of a very wide window. Give the new variant a short name
and click **Try a variant**. Your first [arrangement](words.md#arrangement) stays under **Original**. Make your changes
in the new one. Up to four variants share the recordings in this browser.

- **Switch** saves your edits and opens the other variant at the same time in the song. If the
  song was playing, it resumes after a short pause. Switching clears the undo history.
- **What is different** lists changed [tracks](words.md#track) and the [bars](words.md#bar) where changed [clips](words.md#clip) start.
- **Take tracks…** opens the [track chooser](sharing.md). Choose the tracks to add as copies.
- **Keep this one** asks before moving the others to **Earlier versions…**, where you can restore them.

**Back up all songs…** includes each other variant as a separate song with its recordings.
They come back as independent songs. **Save a copy** includes only the open variant.

## Find a song or take something from it

In **Songs…**, type words from the song name, tracks, clips, parts, recordings or notepad,
including imported lyrics. Each word must match. The small picture shows where the tracks play.
The list gives the opening [tempo](words.md#tempo), key and track count. Try these filters together or on their own.

- `bpm:120` finds songs that start at 120 [BPM](words.md#bpm).
- `key:Aminor` finds songs in A minor. Use sharps and leave out spaces.
- `uses:piano` finds a piano even on a renamed track. Try the name of a [plugin](words.md#plugin) too.

Choose **Take from this song…** beside another song. Tick the tracks you want, or use
**Choose clips…** and **Preview clips…** for individual clips. Listen alone or with the open song.
**Add to song** brings in the tracks and their recordings in one undo step. The other song stays as it was.
See [Swapping tracks](sharing.md) for the tempo and plugin choices.

## Back up all songs

Open the project menu and choose **Project › Back up all songs…**, then **Back up**. You get one
`.bloodbackup` file with all songs, their recordings, your own templates and sounds, and your theme and size.
Put it on another disk or online. Chrome and Edge ask where to save it. Firefox and Safari
download it, and more than 1 GB comes as several files. Keep all of them.

Tick **Earlier versions of the songs** to take those along too. The line below says how many there
are and how much they add. The tick is already set if they make the backup less than a tenth larger.

When finished plugin audio is available, Bloodline asks about it next. Tick **With the sound of
plugins** to take it along. The number beside the tick shows the extra bytes for FLAC audio and its
index. For songs you have closed, the backup uses audio that came with the file and matching results
still stored in this browser. Open older songs with the companion first to let their plugins finish.
If there is too much plugin audio, or some of it cannot be packed, the backup still has all songs
and recordings. Bloodline then names the songs that go without some of it.

To get songs back, choose **Bring songs back…** in the same window, or drop the file into
Bloodline. Choose the songs you want. They are added to the ones you have. If a song of the
same name is there, pick **Keep both** or **Replace the one here**. Replacing asks once more,
because it deletes the old song with its earlier versions. If some versions in the backup cannot be
brought back, for example because the disk is full, the old song stays. Older backups still open.

An empty song and the **Songs…** list say when you last made a backup. After two weeks with
changes, Bloodline reminds you when it starts. You can switch that off in the backup window.

## Move songs to the installed program

1. Open the project menu in the browser where you made the songs. Under **Other programs**, choose **Move to the Bloodline app…**
   and **Back up**. This takes earlier versions and available plugin sound along. The same window has the link to the
   download and names the computers it is for. Your songs stay in the browser.
2. In the installed program choose **Bring songs from your browser…** on the empty screen or under **Other programs**
   in the project menu. Backups in Downloads appear newest first. Open one to take all its parts together.
   If you saved it elsewhere, choose all its files together. Check for missing files before going on.
3. Tick what you want and choose **Bring back**. Settings can include your shortcuts, grooves and lists of key names.
   Repeat for each web address where you have songs. Songs with names already here start unticked. If two different
   songs have the same name, tick the second one and choose **Keep both**.

## Take your settings to another computer

Shortcuts, colours and the like belong to one browser. Take them along in a file.

1. Open **Preferences** and click **Files**, then **Save my settings…**. You get one `.bloodsettings` file.
2. On the other computer, click **Bring in settings…** in the same place, or drop the file into Bloodline.
3. Tick what you want and click **Bring in**. Each line says what is there now and what will come. If you made something of your own
   there, such as other shortcuts, its line starts without a tick. What you leave out stays as it is.

The file has your shortcuts, theme, own colours, size, language and names of notes, the heights of the editors, favourites, the [metronome](words.md#metronome), whether loud noise fades out, controllers,
[grooves](words.md#groove), names of keys, and your own sounds and templates with their recordings. Sounds, templates, grooves and names of keys join the
ones you have.

Your songs are not in it: use **Back up all songs…** for those. It also leaves out the pairing with the companion app, folders, and the
sound devices of the computer. Pair and choose them again. What you assigned to a controller waits until
one of that name is connected. It does not take the place of anything you have assigned on it since.
A damaged file changes nothing. If the file is from a newer Bloodline, the window names what this one cannot use.

## Go back to how it was

Before anything changes, Bloodline keeps your present settings in this browser. If there is no room for them, it brings nothing in and
says so. From then on, **Go back to how it was…** stands below **Bring in settings…**. It shows what would change; click **Go back**.

- The parts that you had brought in are as before the file again, also where you have changed them since. Other parts stay as they are.
- The sounds, templates, grooves and names of keys that came with the file go away. Those you made or changed since stay.
- After several files, it goes back one file at a time, the last one first, until you are at the settings from before the first.

The button stays until you have gone back all the way. If you clear the data of the browser, the way back is gone too.

## Check a backup

A backup is only worth something if it can be opened. After **Back up**, click **Check this backup…** and choose the file you
just saved: the browser cannot find it by itself. For an older one, click **Check a backup…**. Bloodline reads all of the file and
opens every song in it, without changing anything here. **Stop** ends it at any time.

The list then shows each song with its length, tracks and date, and says **Complete** or what is damaged or missing. **Bring in**
adds that one song beside the ones you have. A song with a damaged recording cannot be brought in, so make a new backup while
the song is still in your browser. If the backup came as several files, choose all of them together.

You can check `.bloodline` files as well. If you keep copies in a folder, as described below, **Check copies in the
folder…** starts there.

## Keep copies in a folder

In the installed program, copies are on from the start. Bloodline makes a **Bloodline** folder in **Documents** with
the first copy. Choose **Show in folder** under **Project** in the project menu or beside a song in **Songs…** to see
its latest copy. Opening a recognised copy offers the saved song first. Choose **Open separate copy** to work on it separately.
To change the folder or stop copying, open **Preferences** and choose **Files**. The originals stay in Bloodline.

In a browser, let Chrome or Edge write each song you work on to a folder of your computer as well. If the data of the browser is
ever cleared, those files are still there. A folder that also goes to another disk or online is even safer.

1. Open **Preferences** and click **Files**, then **Keep copies in a folder…**. Choose or make a folder and allow the browser
   to change files in it.
2. Go on working. A minute after your last change, the open song is written there with all its recordings. The page
   names the last copy.
3. To get a song back, choose **Open file** and pick the copy with the date you want. It opens as a new song.

The last three copies of each song stay, and an empty song is not copied. Older ones are deleted, but never a file that you changed or put there yourself.
Copies are not made while you record. Songs over 200 MB are written every ten minutes at most, and after you rename a song,
the copies with the old name stay. Songs that you do not open are not copied: **Back up all songs…** has them all. The copies leave
out the videos and the finished sound of plugins.

After you start the browser again, it may want to be asked once more. Click **Allow…** in the line at the top. If the disk is full or
the folder is gone, Bloodline says so. Your song is still in the browser, and the earlier copies stay.

Firefox and Safari cannot write to a folder. There, Bloodline reminds you after an hour of work on a song without a saved copy.
Click **Save a copy** in that line.

## See what takes space, and make some

1. Open **Preferences** and click **Files**, then **Space…**. Or press **Ctrl+K** and type **space**.
   The largest song is at the top, and a bar beside each song compares it with that one. Recordings that several songs share are
   counted once, in a line of their own.
2. Look at the ring. Its middle says how much is still free. Point at a part, or go through them with the arrow keys, to see its
   size and light up its line. Pointing at a line lights up its part. Parts too small to see are joined as **Others**. In a narrow
   window there is only the list.
3. Click **Details…** beside a song to see what it uses. The buttons make room:

![The ring shows what takes space, with what is free in its middle. The list beside it has the same colours.](space.png)

- **Unused files**: recordings that no clip, instrument or [frozen](words.md#freeze) track uses. What undo needs stays. Open the song first.
- **Earlier versions**: the versions without a name, and recordings that only they use. Those you named stay, and so do
  the variants of the song.
- **Recordings that could be the same**: they are equally long. **Join** looks for those with exactly the same sound and stores them
  once. All clips and names stay. A file that you drop again is stored once from the start.
- **Undo steps**: what you can still take back in that song. They have no button.
- **Stretched sound**: you lose nothing. Bloodline makes it again from your recordings. The open song keeps what it plays.
- **Sound from plugins**: tracks play without their plugins until the companion app has made it again. It needs all of
  those plugins. This one is in the list of all songs.
- **Videos beside your songs**: also in the list of all songs. After a reload, a song asks for its video file again.
- **Temporary files of large exports**: also in the list of all songs. The browser builds a large export in them. They go with a
  later export, an hour or more after they were made. Let a download finish before you remove them.

**Kept for all songs** counts your own sounds and templates, reference songs, the last exports of your songs, and the lists of your folders and albums.
Delete those where you use them.

Unused files, versions, plugin sound, videos and temporary files ask first, and you cannot undo it. A recording stays as long as one song needs
it. If a song is open in another tab, close that tab first. To free all that a song takes, delete it in **Songs…**.

If the browser has no space left for a change or a recording, Bloodline first removes the sound from plugins, the undo steps of
all songs and the videos by itself. Then the oldest versions without a name go. If that is not enough, it says what was not saved.
Your own sounds, templates and reference songs make room in the same way, but take no versions.

The sound from plugins stays for every song that is open. If it was removed from another song, a message names the tracks, and
again when you open that song without the companion app. Click **Make it again** there. Bloodline makes the sound once there is room
and the companion runs with those plugins.

When little space is left, Bloodline warns you with a button that leads here. Below a tenth, the ring also names what to remove first.
Stretched sound of songs that are not open comes before all else, because Bloodline makes it again by itself. Some browsers do not tell how full the disk
is, so keep an eye on it yourself too, and make backups.

## Keep an editable copy of one song

1. Open the project menu at the top left. Choose **Project › Rename** to give the song a name.
   Press **Enter**. Renaming alone does not make a copy.
2. Choose **Save and send › Save a copy** or press **Ctrl+S**. Wait for the `.bloodline` download.
   Keep it somewhere safe. Each download captures the song as it was when you saved it.
3. To work on that copy, choose **Open file** or press **Ctrl+O**. Pick the file.

The file keeps the arrangement, instruments, notes, [mixer](words.md#mixer) settings and the audio
the project uses. It leaves out unused recordings in **Project audio**. Keep the
originals too. Check for a warning about missing audio after saving or opening.
A missing recording cannot be included in the download.

**Open file** opens it as a new song. To bring in just a few tracks, see
[Swapping tracks](sharing.md).

## Go back several undo steps

Rest the pointer on **Undo** or **Redo**, and the line at the bottom says what the button will do, for example "Undo: move 3 clips".

1. Press **Ctrl+K** and choose **Undo steps…**. The newest of the last hundred steps is at the top.
2. Rest the pointer on a step. A blue band shows where in the song it was.
3. Click the step you want to go back to. The later ones stay in the list, marked as undone, and a click
   on one goes forward again. They are gone when you next change something.

You cannot go back while you record.

You can also undo the next day. The newest fifty steps stay in this browser with each song, and are there again when you reload the
page or come back to the song from another one. Very large steps can make it fewer. Recordings that a step needs stay too, also
when you remove unused files. The steps are not in a saved copy, a backup or a copy of the song. Restoring an earlier version and
switching to another variant start without steps.

## Go back to an earlier version

Bloodline keeps older versions of your work in this browser, about every ten minutes
while you make changes. Each song has its own.

1. Open the project menu and choose **Project › Earlier versions…**.
2. The list is grouped by day, with the newest open. A named version has a badge and stays at the top of
   its day. Each row says in a few words what changed since the one before. **Look** shows the tracks
   of that version beside those of now. **Restore** opens it. The song you have open is kept in the
   list too, so you can go back.
3. Click **What changed** to read what is different in the song now, track by track: clips, volume, [effects](words.md#effect) and more.
   Click a line to see its place in the arrangement. Nothing in the song changes until you click **Restore this version**.
4. Was only one track better? Click **Bring this track back…** beside its name. The [track chooser](sharing.md) opens, where you
   can listen to it alone or with the song. **Add to song** puts it below the others with its recordings, in one undo step, and the
   track you have now stays. It [sends](words.md#send) to the returns that are still in the song, and the [mixes you kept](mixing.md) set it again. A
   return that you deleted and the effects of the main track do not come along.
5. To keep the song as it is now, type a **Version name** and click **Keep this version**. To keep one
   from the list, click **Name…** beside it.

**Compare with a file…** in the same window does this for a song file, for instance one that a friend sent back. It then says what
your friend changed, and **Take this track…** adds one of the tracks to your song.

A version with a name is pinned: it stays until you delete it yourself. The others are thinned out as they
get older, and the oldest go first when the browser runs out of space. To let go of a pinned
version, click **Rename…** and clear its name. Versions from a backup begin to age on the day you bring them back.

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
To update your backup after more edits, make it again.

- If you see **Not saved**, keep the page open. Save a copy and [export the mix](export.md)
  while you can.
- If Bloodline says the song is open in another tab, work in that tab or open another song
  in this one. Changes in the second tab are not saved.
- Open **Preferences** from the project menu or the gear. Click **Files** to check
  the storage space the browser reports. If available, click **Ask the browser to keep them**
  to request protection when space runs low. The browser can refuse. Bloodline also asks once by itself,
  when it saves your first change.

Clearing site data can erase your songs and their recordings, even after the
browser agrees to keep them.
