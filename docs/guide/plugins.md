# Use VST3 and CLAP plugins

[First song and guide index](README.md) · [Mixing](mixing.md) · [Instruments](instruments.md)

Bloodline’s [effects](effects.md) and [instruments](instruments.md) run in the browser. To use VST3 and CLAP
[plugins](words.md#plugin) on the website, run **Bloodline Companion** on your computer. You can download it for
Windows, Mac and Linux. The installed Bloodline program includes the companion and needs no separate download.

## Connect the companion

![Open Preferences and choose Plugins between Files and Controllers.](plugins.png)

1. Click **Launch Bloodline Companion App** at the top of the window (**Companion** if the window
   is narrow). The page **Plugins** of the **Preferences** opens too. The first time, click
   **Download…** there, save the file from the page that opens and open it.
   After that, the button opens it, and says **Companion on** once it is connected. If you move the file, open it
   once yourself again. Your computer may warn that it doesn’t know the program yet.
   On a Mac and on Linux the first start takes a step more: see **On a Mac** and **On Linux** below.
2. If the browser asks, allow Bloodline to open the companion and to reach apps on
   this computer. If it stays missing, check that it’s running and click **Look again**.
3. Click **Show a code**. Copy the six digits from the companion’s window into
   **Code** and click **Pair**. Use **Show a new code** if you need another one.
   The browser remembers the pairing.
4. Wait for the scan. The panel lists any files it couldn’t open. After installing
   another plugin, click **Look for new plugins**. Click **Close** to return to the song.

## On a Mac

You need macOS 11 or newer. The app is for Macs with an Apple or an Intel processor.

1. Get the file that ends in `mac.zip` from the [download page](https://github.com/mkecasewire/bloodline-daw/releases/tag/companion) and open it. Drag
   **Bloodline Companion** into your **Applications** folder and open it there. macOS blocks it the first time, because Apple has not
   checked it. Close the message with **Done**.
2. Open **System Settings**, **Privacy & Security**, and scroll down to **Security**. Click **Open Anyway** and enter your
   password. macOS offers this for about an hour after you tried to open the app, and asks only once for each copy.
3. In Bloodline, open **Preferences**, **Plugins** and click **Look again**. Then go on with **Show a code** above.

macOS may ask whether the companion may read your desktop, documents, downloads or another drive. That happens only after you let Bloodline look for
Ableton sets or chose a folder there. If you say no, it leaves that folder out. You can change your answer in
**System Settings**, **Privacy & Security**, **Files and Folders**.

VST3 plugins must lie in `/Library/Audio/Plug-Ins/VST3`, where installers put them, or in the same folder inside your own **Library**. These do not run:

- VST2 plugins and Audio Units.
- Plugins made only for Intel processors, on a Mac with an Apple processor. Look for a newer version.
- A few plugins that macOS does not let the companion load. The Plugins page lists them with the reason.

## On Linux

You need a 64-bit PC with Ubuntu 22.04 or newer, or a Fedora or Arch of today, and GTK 3, which most desktops have already.

1. Get the file that ends in `linux.tar.gz` from the [download page](https://github.com/mkecasewire/bloodline-daw/releases/tag/companion) and
   unpack it. Put the folder `bloodline-companion` where it can stay, for example in your home folder. Nothing is installed.
2. Open **BloodlineCompanion** in that folder. If a double-click does nothing, open a terminal in the folder and type `./BloodlineCompanion`.
   It says there what is missing if it can’t start.
3. In Bloodline, open **Preferences**, **Plugins** and click **Look again**. Then go on with **Show a code** above.

After that, Bloodline can start it too. The browser may ask whether to open **xdg-open**: that is how Linux starts the companion. If you move
the folder, start the companion once yourself again.

VST3 plugins must lie in `.vst3` in your home folder, or in `/usr/lib/vst3`, `/usr/lib64/vst3`, `/usr/local/lib/vst3` or `/usr/local/lib64/vst3`.
Folders inside these count too. Files and folders that begin with a dot are hidden: in most file managers **Ctrl+H** shows them.

These do not work:

- Plugins made for Windows. Get the version for Linux from the maker.
- VST2, LV2 and LADSPA plugins.
- Windows of plugins on a desktop with Wayland alone, without its part for X11 (XWayland). Their sound works.
- Computers with an ARM processor, such as a Raspberry Pi.

## Coming from Windows

Choose **Save a copy** in Bloodline on Windows and open that file on Linux. The song keeps its plugins, and each one plays again if its maker has the
same plugin for Linux and you installed it. Its settings are in the song, but it is up to the maker whether both versions understand them. For the others, see
**Replace plugins that you do not have** below. Until then you hear those [tracks](words.md#track) without the plugin.

## CLAP plugins

The companion also runs CLAP plugins. They stand in the same list as VST3 plugins, with **CLAP** or **VST3** beside each name, and work the same way.
Click **Look for new plugins** after you have installed one. It finds them in these folders and the ones inside them:

- Windows: `C:\Program Files\Common Files\CLAP` and `%LOCALAPPDATA%\Programs\Common\CLAP`.
- Mac: `/Library/Audio/Plug-Ins/CLAP`, or the same folder inside your own **Library**.
- Linux: `.clap` in your home folder, and the folders `clap` beside the folders `vst3` above.

If you have an older companion, get the newest one. On a Mac, CLAP has only been tried with a test plugin so far.

If a plugin is there as both, choose either. The song keeps the one you chose, and its settings do not fit the other. While a song plays, the
knobs in the window of a CLAP plugin move a little ahead of what you hear.

## Open a song with plugins

When you open a song, its plugins have to load first. If that takes longer than half a second, a box below the bar names what is loading
and shows how much is ready and left. The time display counts too.

- Press Play meanwhile, and the song starts by itself as soon as all is there. The box below the bar says so.
- A long song starts once the next part of every track is ready. The rest is made while you listen, first what you hear next. If you
  jump far ahead during this time, some tracks may be silent there for a moment.
- **Play now**, or Play once more, starts at once. Tracks whose plugins are not ready play without them until they are.
- **Stop** or **Escape** ends the waiting.
- A plugin that does not open within half a minute is named, and the song starts without it. It may be asking you something in a window of its own.
- A track that has not changed since last time plays its stored sound, so it need not wait for its plugins.

Without the companion nothing is waited for.

## Put an effect on a track

1. Click **FX** on a track, group, return or **Main**, then **+ Add** and **Plugin…**.
   **Connect** opens the Plugins preferences if you still need to pair.
2. Type part of the name, maker, kind or a tag to narrow the list. Use **More** and **Back**
   to change pages. Click an [effect](words.md#effect) to add it or **Cancel** to leave the list.
3. Adjust the sound in the plugin’s own window. To get back to it, select the
   effect in the chain and click **Open its window**. The project remembers
   the settings. On Windows, **Space** also plays and pauses the song from there, unless you are typing in
   the plugin. Use **On** to [bypass](words.md#bypass) it or **Remove** to take it out of the chain.

## Find and organise plugins

Open **FX** from a track or its [mixer](words.md#mixer) strip, or use **Ctrl+K** and search for **VST**, **CLAP** or **Add effect: Plugin…**.
For a missing plugin, select **Choose…**, then **Browse plugins…**. For an instrument, open the list from its instrument panel.

- Type one or more words, such as a maker and [**delay**](words.md#delay). The list answers as you type. Use the up and down arrows in the search field and press **Enter** to choose.
- Favourites and the plugins you used last stand at the top. Click **By maker** to bring related plugins together, then click a maker to fold that group. **By kind** groups by kind, and **By name** puts newer versions first.
  To see the kinds that plugins report, update the companion.
- A badge says **VST3** or **CLAP**, **Instrument** or **Effect**, and **Failed** if that plugin failed to load. Point at **Failed** to read why.
- Use **Star** to add a plugin to **Favourites**. Click **Starred** to take it off the list. **Last ten** shows recent choices.
- Click **Tags…**, type your own words and press **Enter**. Clear the field and save to remove them.
- Use **Hide** to shorten the list. To bring a plugin back, click **Hidden**, then **Show**.

These choices belong to your browser. A new scan keeps them. They travel with your settings in a backup.

## Let a plugin listen to another track (sidechain)

A [compressor](words.md#compressor) that ducks the bass under the kick needs to hear the kick. If a plugin has a second input, often called [sidechain](words.md#sidechain), its
panel shows **Sidechain** at the top right, as our own **Compressor** does.

1. Select the plugin in the chain and click the field beside **Sidechain**. Choose the track.
2. Choose whether it hears that track **Before its effects** or **After its effects**.
3. Switch the plugin itself to its external sidechain, in its own window. Each maker calls that something else.

The list leaves out tracks that would send sound round in a circle. Choose **No track** to end it. An
[Ableton set](ableton.md) brings its choice along. If the field is missing, open the plugin with the companion running. An older companion has
no second input for plugins, and Bloodline then says so once.

The same choice works when you play keys and while [launcher](words.md#launcher) cells play. A plugin on a group,
return or Main hears the live mix of its chosen track, as does an instrument you play by hand.
An individual cell on a plugin track is prepared ahead. Its sidechain repeats with the cell,
using the chosen track from the beginning of the song. For a kick that changes while you play,
put the compressor on a group around the bass.

Plugins also follow the [tempo](words.md#tempo) and [time signature](words.md#time-signature) at every change in the song.

## Play notes with a plugin

1. Open the **Instrument** panel of a track with the small keys beside **FX**, or choose
   **Instrument** in its menu.
2. Click the kind of instrument and choose **Plugin…**. Pick one from the list.
3. Choose a sound in the plugin’s own window. Then play the song to hear the note [clips](words.md#clip).

You can also [play it by hand](playing.md), and it plays notes in the
[clip launcher](launcher.md) once Bloodline has prepared the cell. An older companion only knows effects. If yours finds no
instruments, get the newest one.

Play with the sustain pedal on a [MIDI](words.md#midi) keyboard to hear the instrument’s own pedal sound. [Pitch](words.md#pitch) bend,
modulation and key pressure also reach the instrument. Each plugin decides which controls it uses.
Note clips keep the wheels and pressure. They keep the pedal’s effect as longer notes, so a separate
pedal noise you hear while playing is missing from the recording, [freeze](words.md#freeze) and export.

To make a knob change during the song, click **Automate a setting…** beside the plugin. See
[Automation](automation.md).

## Mix separate outputs

1. In the instrument's own window, assign sounds to [stereo](words.md#stereo) outputs. For example, send the snare to the second pair.
2. Click **Outputs…** on the instrument and choose the pairs you want to mix separately. Click **Done**.
   The first pair stays on the instrument track. Up to seven other pairs get tracks with the names the plugin gives them.
3. Mix those tracks in the instrument's group. Its own effects apply to the first pair only.
   Put effects on the group to hear them on all pairs. To remove one route, delete its track. **Undo** brings it back.

The separate tracks play with the [arrangement](words.md#arrangement) and feed freezes and exports. Freeze the group to keep all the
pairs together when moving the song to a computer without the plugin. An older companion sends just the first
pair. Update it to hear separate outputs. Notes played by hand and launcher cells still use the first pair only.

## Keep and share plugin sounds

1. Open a plugin instrument or effect. Adjust it in its own window, then click **Keep…** above the plugin in Bloodline. Give it a name and click **Save**. It belongs to [My sounds…](app) in this browser.
2. Type part of a name in **Find a sound**. Open the list or use **Previous** and **Next**. The up and down arrows step through matches while you are in the search box. Try sounds while the song plays. **Undo** brings back the previous settings.
3. In **My sounds…**, tick the sounds you want to share and save them to a file. On the other computer, choose **Add from a file…**. Backups include these sounds too.

A plugin shows only sounds saved for its own identifier. Two editions with the same name can have different identifiers. The file contains the settings. The other computer needs the matching plugin and its own copies of any recordings the plugin uses.

## Replace plugins that you do not have

Search for **Missing plugins…** with Ctrl+K, or open the list from **Preferences**, **Plugins**, or after an Ableton import.
Each missing plugin stands there once, with the number of its places in the song.

1. Click **Choose…** and pick a plugin or one of our own effects. Likely ones come first: newer versions, plugins of the same
   maker, and our effect that does the same.
2. To replace only one place, click **Replace…** in the panel of that plugin, then **In all … places**.

A stand-in starts with its usual settings, because plugins do not understand each other’s. It is switched off where the plugin was
switched off. The missing plugin stays in the song with its settings and [automation](words.md#automation). **Use the original again** brings it back, also
after you have installed it. Undo takes back each choice in one step.

Bloodline remembers your choices on this computer and offers them in the next song, but uses them only when you click.
**Earlier choices…** lists and removes them. Plugins on frozen tracks are not in the list. Unfreeze the track first.

## When a plugin stops answering

The latest companion ends a plugin that takes more than **8 seconds** to return sound. It waits up to **10 minutes** for
a plugin to open, show its window or load settings, since it may be reading a large library or asking about a licence.
Other requests, including saving settings, get **one minute**. Look behind the song for a window asking for an answer.

The song goes on without the plugin. Your last saved settings stay in the song. Changes the plugin never finished
saving can be lost. Choose **Try again** to reopen it with those saved settings or **Leave it off** to keep playing.
After two failures this browser skips it in other songs too. Click **Open its window** in the plugin panel to retry.

In **Preferences**, choose **Plugins** and [Plugin list…](app) to see the format of each plugin and when this browser
last saw it fail. A scan gives each file **30 seconds**. Click **Look for new plugins** to try failed files again.
The companion keeps old scan failures without dates, so the list can show **Time unknown**.

## Check the sound before exporting

The companion processes the track ahead of playback. While it works you may hear
the track without the plugin. Wait for the panel to say the track plays through it.
An effect that rings on for more than ten seconds after the last clip gets cut off.

Without the companion, Bloodline can play a matching result stored in this browser.
Changing the sound going into the plugin can make that result unusable. The browser
can also clear it.

## Take the sound along

Wait for the plugins to finish. Choose **Save a copy**, **Send tracks** or **Back up all songs…**.
When there is finished audio, **With the sound of plugins** shows how much space it adds.
For a copy or tracks this is an estimate, with the time that packing takes. Tick it and choose **Continue**. Older versions can open the file and ignore this extra audio.
A file has room for about 23 minutes of stereo plugin audio at 48 kHz, all tracks added together.
Tracks that do not fit stay out, and Bloodline says how many.

A computer without the plugins can play the stored sound. The plugin panel tells you when
this happens. Changing the input, timing or settings can break the match. Connect the companion
with the plugins to make the new sound. When sending tracks, include the other tracks they
listen to and keep the same tempo. A whole song is the safest way to keep a group mix.

## What does not work yet

- A plugin can listen to one track only, also if it has more inputs.
- VST2 plugins are not supported. An [Ableton set](ableton.md) can use the
  VST3 version of a VST2 plugin.

## Open or save a plugin sound

With the companion connected, drop one **.vstpreset** file on a track. Bloodline checks the plugin ID and uses the first active copy of that plugin on the track. If it is missing from the track, you can add it. Adding an instrument replaces the previous instrument. **Undo** takes back the whole change.

A **.fxp** sound or **.fxb** bank from VST2 needs a VST3 version that identifies itself as the replacement for that exact plugin. Bloodline passes the saved block of settings to it. Some plugins refuse old settings. Files that list individual parameter values instead of a block are unsupported.

To keep a sound outside Bloodline, open the VST3 plugin and click **Save file…** beside **Keep…**, or search for **Save the sound as a file**. Your download is a **.vstpreset** with the settings that make the sound. It does not include the plugin, its window layout or any recordings it uses.
