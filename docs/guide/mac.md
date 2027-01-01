# Bloodline on a Mac

[First song and guide index](README.md) · [Saving and backups](storage.md) · [Plugins](plugins.md)

## Install Bloodline

You need macOS 13 or newer. The same file works on Macs with an Apple and with an Intel processor.

1. Open the file that ends in `.dmg` from the Bloodline release.
2. Drag **Bloodline** into the **Applications** folder. Then you can eject the opened file.
3. Open **Bloodline** in **Applications**. You can work without the internet.

macOS blocks the first start, because Apple has not checked Bloodline. Check where the file came from. Only if you
trust it, go on like this:

1. Close the message with **Done**.
2. Open **System Settings**, then **Privacy & Security**, and scroll down to **Security**.
3. Click **Open Anyway** and enter your password. macOS offers this for about an hour after you tried to open Bloodline.

This is needed once for each download, also of the same version. If in doubt, leave it closed and use the website.

## Bring your songs over

In the browser where you made the songs, open the project menu, then **Other programs**, and choose
**Move to the Bloodline app…**. Keep all the files of the backup together. In the program choose
**Bring songs from your browser…** in the same place and check the songs before you put the backup away. The website keeps its own songs.
Later changes in one place do not appear in the other.

## Find your songs and copies

Open [Songs…](app) to see your work. Bloodline keeps your songs, recordings and settings in
`~/Library/Application Support/Bloodline`. The `~` stands for your home folder. Leave that folder to the program.

By default you also get a song file ending in `.bloodline` in the **Bloodline** folder inside **Documents**.
macOS may ask whether Bloodline may write there. If you say no, everything but these copies goes on working.
Choose **Show in folder** to find a copy. Double-click a song file to open it.
Use [Back up all songs…](app) to keep a copy on a different disk.

## Use plugins

The companion starts with Bloodline. There is no second download or code to type.
Install the Mac version of a VST3 or CLAP plugin. In **Preferences** choose **Plugins**,
then **Look for new plugins**. See [Use plugins](plugins.md) for adding one to a track.
Plugins go in `/Library/Audio/Plug-Ins/VST3` or `/Library/Audio/Plug-Ins/CLAP`, where installers put them, or in the
same folders inside your own **Library**. On a Mac with an Apple processor, plugins made only for Intel do not run.
VST2 plugins and Audio Units do not run on any Mac. CLAP has only been tried with a test plugin on a Mac so far.

## Record a microphone

macOS asks whether Bloodline may use the microphone. Choose **Allow** to record. If you said no, open
**System Settings**, **Privacy & Security**, **Microphone** and turn on **Bloodline**.
For the folders that Bloodline may read, look under **Files and Folders** in the same place.

## Get updates

Bloodline checks when it starts and once a day. You can turn off the checks in **Preferences**.
If there is a new version, Bloodline offers to open the page with the download. It does not install it by itself.

1. Close Bloodline and open the new `.dmg`.
2. Drag **Bloodline** into **Applications** and choose **Replace**. Your songs and settings stay.
3. Open it, and allow it once more with **Open Anyway** as above.

macOS may ask for the microphone and for folders again after a new version.
In the guide, open **Pages** and choose **About** to see the version and licences.

## Go back to the website

Save a copy of one song or choose [Back up all songs…](app) for the whole collection.
Open the website and drop the `.bloodline` song or `.bloodbackup` backup on it.
If the backup came in parts, select them together. Check that the songs open and play.
To use plugins on the website, connect its separate companion.

## Remove Bloodline

Close Bloodline and drag it from **Applications** into the **Bin** or **Trash**.
Your songs, settings and copies stay where they are.

To erase the program's own songs and settings too, first make a backup and check it. Then click **Go** in the menu bar
of the Finder, choose **Go to Folder…**, type `~/Library/Application Support` and delete the folder **Bloodline** there.
The copies in **Documents** stay.
