# Bloodline on Windows

[First song and guide index](README.md) · [Saving and backups](storage.md) · [Plugins](plugins.md)

## Install Bloodline

Download the setup file from the [Bloodline release](https://github.com/mkecasewire/bloodline-daw/releases/tag/app)
and open it. You need 64-bit Windows 10 or 11.

The file is signed. Windows may still say **Windows protected your PC**, because it does not know
a new program yet. Check where the file came from. Only if you trust it, choose **More info**
and then **Run anyway**. If in doubt, close the warning and use the website.

On Windows 11, **Smart App Control** may block the file altogether. Leave that protection on
and use the website if Windows gives you no way to continue.

Choose the folder and shortcuts you want, then **Install** and **Start Bloodline**.
It installs for your Windows account. You can work without the internet.

## Bring your songs over

In the browser where you made the songs, choose **Move to the Bloodline app…**. Keep all the
files of the backup together. In the program choose **Bring songs from your browser…** and
check the songs before you put the backup away. The website keeps its own songs.
Later changes in one place do not appear in the other.

## Find your songs and copies

Open [Songs…](app) to see your work. Bloodline saves songs and recordings in
`%LOCALAPPDATA%\Bloodline\data`. Leave that folder to the program.

By default you also get a song file ending in `.bloodline` in `Documents\Bloodline`.
Choose **Show in folder** to find it. Double-click a song file to open it.
Use [Back up all songs…](app) to keep a copy on a different disk.
A copy on the same disk cannot help if the disk breaks.

## Use plugins

The companion starts with Bloodline. There is no second download or code to type.
In **Preferences** choose **Plugins**, then **Look for new plugins** after you install
a VST3 or CLAP plugin. See [Use plugins](plugins.md) for adding one to a track.

## Get updates

Bloodline checks when it starts and once a day. Choose whether to download a new version.
It installs when you close the program. You can turn off the checks in **Preferences**.
In the guide, open **Pages** and choose **About** to see the version and licences.

## Go back to the website

Save a copy of one song or choose [Back up all songs…](app) for the whole collection.
Open the website and drop the `.bloodline` song or `.bloodbackup` backup on it.
If the backup came in parts, select them together. Check that the songs open and play.
To use plugins on the website, connect its separate companion.

## Remove Bloodline

Close Bloodline. Open **Settings** in Windows, then **Apps**, find **Bloodline**
and choose **Uninstall**. Leave **Keep them** selected to keep your songs for another
installation. Removing the songs erases the program’s own data. The files in
`Documents\Bloodline` stay either way.
