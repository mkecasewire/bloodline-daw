# Bloodline on Linux

[First song and guide index](README.md) · [Saving and backups](storage.md) · [Plugins](plugins.md)

## Install Bloodline

This is an early version: it was tried on a simulated screen, and nobody has used it on a real Linux desktop yet.
Keep a backup of your songs, and tell us what does not work.

You need a 64-bit PC with Ubuntu 22.04 or newer, or another recent Linux system. Choose one file
from the Bloodline release. Both let you work without the internet.

- **Ubuntu, Linux Mint, Debian or Pop! OS** — choose the `.deb`. It adds Bloodline to your
  applications menu and lets you open song files and Ableton Live sets with a double-click.
- **Fedora, Arch, openSUSE or another distribution** — choose the `.AppImage`. The whole
  program is in that file.

**On Ubuntu 24.04 and later**, the `.deb` is safer. It gives Bloodline permission to run its
pages in a sandbox, which limits what they can do on your computer. The AppImage may run
without that protection. This matters especially when you open songs from other people.

To install the **.deb**, double-click the file and choose **Install**. Or open a terminal in
the folder with the file and run `sudo apt install ./Bloodline.deb`. Replace `Bloodline.deb`
with the full name of your file, keeping the `./`. Approve the installation when asked.
Open **Bloodline** from the applications menu.

To run the **AppImage**, put it where you want to keep it. Right-click the file, open
**Properties** and under **Permissions** allow it to run as a program. Or open a terminal
in that folder and run `chmod +x Bloodline.AppImage`, using the full name of your file.
Double-click the file to start Bloodline.

## Bring your songs over

In the browser where you made the songs, choose **Move to the Bloodline app…**. Keep all the
files of the backup together. In the program choose **Bring songs from your browser…** and
check the songs before you put the backup away. The website keeps its own songs.
Later changes in one place do not appear in the other.

## Find your songs and copies

Open [Songs…](app) to see your work. Bloodline keeps your songs, recordings and settings in
`~/.local/share/Bloodline`. If `XDG_DATA_HOME` is an absolute path, the folder is `$XDG_DATA_HOME/Bloodline`
instead. Leave that folder to the program.

By default you also get a song file ending in `.bloodline` in the **Bloodline** folder
inside your documents folder. Choose **Show in folder** to find it. With the AppImage,
you can open a song by dropping the file on the Bloodline window.
Use [Back up all songs…](app) to keep a copy on a different disk.

## Use plugins

The companion starts with Bloodline. There is no second download or code to type.
Install the Linux version of a VST3 or CLAP plugin. In **Preferences** choose **Plugins**,
then **Look for new plugins**. See [Use plugins](plugins.md) for adding one to a track.
VST3 plugins go in `.vst3` in your home folder, or in `/usr/lib/vst3`, `/usr/lib64/vst3`, `/usr/local/lib/vst3` or `/usr/local/lib64/vst3`. For CLAP use `.clap` or the corresponding `clap` folders.

## Get updates

Bloodline checks when it starts and once a day. You can turn off the checks in **Preferences**.

- **.deb** — Bloodline offers to open the download page. Download the new `.deb` and install
  it as above. Only the installer needs an administrator’s permission.
- **AppImage** — choose whether to download the update. Bloodline replaces the file when you
  close the program. The new file has the new version in its name. If you made a shortcut to it,
  first rename the file to `Bloodline.AppImage`: a name without a version stays the same.
  If its folder has too little room for the new file, Bloodline keeps the old one and says how
  much to free.

In the guide, open **Pages** and choose **About** to see the version and licences.

## Go back to the website

Save a copy of one song or choose [Back up all songs…](app) for the whole collection.
Open the website and drop the `.bloodline` song or `.bloodbackup` backup on it.
If the backup came in parts, select them together. Check that the songs open and play.
To use plugins on the website, connect its separate companion.

## Remove Bloodline

Close Bloodline. If you installed the `.deb`, find **Bloodline** in your software manager
and choose **Remove**. If you use the AppImage, delete the `.AppImage` file.
Either way, your songs, settings and copies stay where they are.

To erase the program’s own songs and settings too, first make a backup and check it.
Then delete `~/.local/share/Bloodline` or, if `XDG_DATA_HOME` is an absolute path, `$XDG_DATA_HOME/Bloodline`.
In most file managers **Ctrl+H** shows hidden folders such as `.local`.
The copies in your documents folder stay.
