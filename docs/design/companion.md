# Companion app for VST3 plugins

A web page cannot load a plugin. The companion is a small Windows program that runs next to the browser, loads the VST3
plugins on that computer and processes audio for the page. It lives in `companion/` and is written in C++, because
[Steinberg's VST3 kit](https://github.com/steinbergmedia/vst3sdk) is. The kit is free under the MIT licence since
version 3.8. Nothing in `dist/` depends on either.

The approach was tried first with a throwaway program and FabFilter Pro-Q 3 on Windows 11 and Chrome 159: a knob turn was
heard after about 60 ms, of which 40 ms was the browser's reported output delay; five minutes of stereo took 0.45 s; and
processing from 10 ms ahead of the playhead gave no gaps.

## How a track uses a plugin

The page knows what comes next in the song, so it sends audio **ahead of the playhead** and keeps the result as a sample.
Playback and export read that sample and never wait for the companion. A turned knob processes again from about 10 ms after
the playhead. Results are stored in the browser, so a song sounds the same without the companion.

How the page does this is in [Plugins on tracks](../architecture.md#plugins-on-tracks).

## Processes

```
page ──WebSocket on 127.0.0.1:47813── companion ──pipes── one process per open plugin
                                          └─────pipes──── one short process per plugin file while scanning
```

The companion itself never loads a plugin. A plugin that crashes or hangs takes only its own process with it, and the page
is told. Every request to a plugin has an answer or an error within a time: 8 s for sound, ten minutes for opening it, showing its window
and loading settings, which can ask for a licence or read a whole library, and a minute for the rest. A plugin that takes longer
is ended like one that crashed. A file that crashes or takes over 30 s while scanning is remembered as failed, and is tried again only when
the file changes or the user asks. If the maker describes the plugin in `moduleinfo.json`, scanning takes that and does not open the
file. Should it then fail to open when it is first used, it counts as failed from there on.

Windows gives a window time to draw and to run its timers only once no other message is left. A plugin may report new values with
every piece of audio, so these are collected and shown up to 60 times a second, less often if a plugin is slow to show them.
Some plugins, such as Pro-Q 3, draw their analyser at this pace. A plugin is switched off and on again only for changes that
need it, such as another delay, not each time that one of its values or names has changed.
What the sound part of a plugin tells its window directly is passed on at once, on the thread it comes from.

It runs on Windows. Everything that belongs to one system is behind `companion/src/platform.h`, with a folder for each system beside it.
Those for macOS and Linux do all that the one for Windows does. On Linux, the windows of plugins need X11, which Wayland desktops bring along.

## Starting it

At every start the browser companion registers the address `bloodline-companion:` with Windows for this user, so **Launch Bloodline
Companion App** in the bar can open it later. A browser asks the user before it opens an address like this. Any website can use the address, so the
companion ignores what stands after the colon: it only starts, or shows the window of the one that runs. On a Mac the address stands in the
program's `Info.plist`, and macOS follows the program when it is moved. On Linux each start writes a `.desktop` file for this user.

## Inside the installed program

The [installed program](desktop.md) starts its own copy with `--app <data folder> <port>`. It passes the folder
`companion` under its own data and port zero, so the system chooses a free loopback port. One random 64-digit
hex key goes through standard input and the companion prints one line such as `{"port":51234}`. The input stays
open until it must end, taking the plugin helpers with it. It opens no companion window and registers no addresses.

Only `bloodline://app` with that key can use this port. There are no pairing codes. The desktop host replaces
only the WebSocket address in the policy of the served index. The page asks for the address and key through
`companionAddress` before opening a connection, including a second one for a driver. Neither value is saved.
After an unexpected exit the host tries once more with the same port and a fresh key and signals the page.

The program starts a Live search or requests driver inputs only on the person's command. In its own folder
the answer is yes for both, including `inputs.txt` for the driver. A sound folder still needs the system chooser.

## Who may connect to the browser companion

Any website can try to reach a program on this computer, so every connection passes these checks in order:

1. It listens on `127.0.0.1` only, and the `Host` header must be exactly `127.0.0.1:47813`. This stops a website that
   points its own name at this computer.
2. The `Origin` header must be Bloodline's: `http://localhost` or `http://127.0.0.1` on any port, or the public website
   `https://mkecasewire.github.io`. A browser that knows local network access also asks the user before that website may reach this
   computer. The origin covers every page of that GitHub account, so nothing but Bloodline should be published there.
3. The page must be **paired**. It asks, the companion shows a six-digit code in its own window, and the user types it into
   the page. The page then gets a random 256-bit key to keep. The companion keeps only the key's SHA-256 and its origin.
   Five wrong codes end pairing for a minute.

Until a page is paired, `hello`, `pair` and `code` are the only requests answered. A page names a plugin by the id from the
companion's own scan, never by a file.

A paired page can also read **audio files** whose whole path it knows, so that an imported song finds its recordings. That
is more than plugins need, so it is kept narrow:

- Nothing is written, and only Ableton Live sets and the folders of sounds below are ever listed. Every refusal of a path has the same words, so a page cannot
  learn which other files exist.
- **Pairing does not give access to Live sets.** The first time a paired page asks for them, the companion asks the user in its
  own window, with No as the default. After that a page is refused without a question, so it cannot go on asking. A box in the
  window shows the answer and changes it. While it is off, sets are neither listed nor read, and switching it off ends a search
  that runs. The answer is in `sets.txt`, and **Disconnect all pages** takes it back.
- **Nor to the inputs of a sound driver**, because an input is a microphone. The first time a paired page starts [a driver](sound-driver.md) with inputs, the companion
  asks in the same way. A box in its window, which is only there where there are drivers, shows the answer and changes it. Without a yes a start with inputs
  is refused, and taking the yes back closes a driver that has any. The answer is in `inputs.txt`, and **Disconnect all pages** takes it back.
- The search for sets covers the fixed and removable drives. On Windows it leaves out the folders of Windows and of programs,
  `AppData`, and links. On Linux it starts in the user's Music, Documents and Desktop folders (from XDG settings when present),
  then the rest of the home folder, then other local mounted drives, breadth-first, leaving out hidden folders, `node_modules`,
  and links. A set is read like an audio file: its name ends in `.als`, and it must begin like one.
- The name must have the ending of an audio format, and the file must begin like that format.
- Only whole local paths are taken (such as `D:\folder\name.wav` on Windows or `/home/me/name.wav` on Linux): no network shares,
  drives or mounts, no `..`, no devices, pipes or sockets, and on Linux nothing under `/proc`, `/sys` or `/dev`. Every check is
  made on the opened file itself, after links are followed.
- If the file is not there, on Windows the same path is tried on the other drives, because drives come back with other letters.
  On Linux, a Windows path such as `C:\...` or a macOS path such as `/Volumes/...` is tried under mounted drives in `/media`,
  `/run/media` and `/mnt`.

**On a Mac** the same rules hold, with these differences:

- Paths are taken as `/Users/…`, `/Volumes/…`, the old form `Macintosh HD:Users:…`, and `C:\…` from songs that were made on Windows. If the file is
  not there, the same path is tried on the Mac's own drive and on those in `/Volumes`.
- Links are followed first, then the file is opened in a way that refuses any link, so that none can be put there in between. Where
  the open file really is decides, with the ending it has there. Nothing below `/dev` or `/.vol` is taken, and pipes and devices are never opened.
- **macOS asks the user itself** before a program reads the desktop, documents, downloads, iCloud Drive or another drive. Until the user has
  allowed Live sets in the companion, all these and the rest of `Library` are left alone, also for the audio files of a song, so
  that no page can bring up such a question. A folder of sounds that the user chose may lie there. A no to macOS leaves out that folder only.
- The search looks through the music folder, documents and desktop, the rest of the home folder, and then the other drives. It leaves
  out `Library`, `System`, `Applications`, the insides of programs and bundles, links, and all that is hidden.
- What is only in iCloud is not downloaded: it is neither listed nor read.

**Folders of sounds.** A paired page can have the user choose a folder in the companion's own window. One question is open at a
time, and closing it chooses nothing. The page then gets a number for that folder and its name, not where it is, and can:

- list the names that end like audio, in the folder and below. Links are not followed, nor hidden folders; invalid UTF-8 names
  are skipped;
- read those files. The path from the folder on may have no `..`, and after links are followed the opened file must still lie in
  the folder (using `openat2` with `RESOLVE_BENEATH` and `RESOLVE_NO_MAGICLINKS` on Linux where available). It must begin like
  audio, as above. Refusals have the same words as above.

The folders are in `folders.txt` and stay until the page removes one, or the user presses **Forget sound folders…** or
**Disconnect all pages**. That also ends a list on its way and refuses the next part of a file. Network folders are not taken.

## Protocol, version 1

One WebSocket. Requests are text: a number chosen by the page, a word, then arguments separated by single spaces. The
answer is JSON with the same number as `re`, and `error` in words if it failed. Events are JSON without `re`.

```
1 hello <key or ->            {"re":1,"version":1,"notes":true,"settings":true,"files":true,"sets":true,"folders":true,"wheels":true,"hands":true,"sides":true,"paired":true}
2 pair                        {"re":2}                       shows a code in the companion's window
3 code 123456                 {"re":3,"key":"<64 hex digits>"}
4 list                        {"re":4,"scanning":false,"plugins":[{"id","name","vendor","version","instrument","kind"}],"failed":[{"file","why"}]}
5 scan                        {"re":5}                       looks for new and changed files, and tries failed ones again
6 open <id> <sample rate>     {"re":6,"plugin":1,"name","vendor","version","latency":0,"side":true,"parameters":519,"window":true}
7 show 1 / hide 1             {"re":7}                       the plugin's own window
8 state 1                     a binary frame of kind 2
9 reset 1                     {"re":9}                       forgets tails, before a jump to another place
10 close 1                    {"re":10}
11 settings 1                 {"re":11,"settings":[{"id","name","value"}]}    those that automation may move, values from 0 to 1
12 text 1 <setting> <values>  {"re":12,"texts":["2.4 kHz"]}                   how the plugin writes up to 1,024 values, empty if it does not say
13 look <path>                {"re":13,"size":1638860}       the bytes of an audio file. The path is the rest of the line, spaces included
14 read <offset> <path>       a binary frame of kind 4       up to 256 KB of it from there on
15 sets / sets stop           {"re":15}                      looks for Live sets on all drives, or ends that. The results are events
16 follow 1 <setting> <value> …    {"re":16}                 moves knobs in the plugin's window, as many pairs as the page likes
17 folder                     {"re":17,"folder":{"id":"<32 hex digits>","name"}}    the user chooses a folder of sounds; without folder if they do not
18 folder forget <id>         {"re":18}
19 samples <id>               {"re":19}                      lists the audio files in it, one folder at a time. The results are events
20 sample <id> <path>         {"re":20,"size":1638860}       like look, for a path from the folder on
21 piece <offset> <id> <path> a binary frame of kind 4       like read
22 listen 1 1                 {"re":22}                      switches the second input on (1) or off (0), and forgets tails
23 cancel 6                  {"re":23}                      gives up a plugin that has not opened yet, by the number of the request for it

{"event":"edit","plugin":1,"count":17,"setting":5,"value":0.7}    the user turned something; count grows by one each time. Without setting and value if it is not one knob
{"event":"touch","plugin":1,"setting":5,"value":0.5}         a hand took hold of a knob, which stands there
{"event":"release","plugin":1,"setting":5,"value":0.7}       it let go. Some plugins send neither of the two
{"event":"changed","plugin":1,"latency":128}                 the plugin's delay changed
{"event":"space","plugin":1,"shift":true}                    the user pressed the space bar there, but not to write; shift only if that was held
{"event":"hidden","plugin":1}                                the user closed its window
{"event":"gone","plugin":1}                                  its process ended without being asked to
{"event":"sets","search":15,"files":[{"path","size","time"}],"done":false}    sets that were found, with the time of the last change in ms;
                                                        also "asks":true while the user is asked, and "refused":true with "done"
{"event":"samples","list":19,"paths":["Kicks/Boom.wav"],"done":false}    audio files in a folder of sounds; also "gone":true with "done" if it is not there
{"event":"scanned"}                                          ask for the list again
```

A binary frame starts with 48 bytes, little-endian. The answer has the same `re` and `plugin`.

```
u32 kind      1 audio, 2 state, 3 state saved by the VST2 version of the plugin, 4 part of a file, 5 audio with a second input
u32 re
u32 plugin
u32 frames    audio: 1 to 65,536 per channel, always stereo. Otherwise 0
f64 at        audio: position in frames from the start of the song. part of a file: its offset. Otherwise 0
f64 bpm
f64 beats_per_bar
u32 count     in an audio answer: the newest edit that this audio already includes. In an audio request: the number of moves, up to 65,536. part of a file: its bytes
u32 extra     state 3: the VST2 id of the plugin. audio: the number of notes, up to 16,384. Otherwise 0
then          audio: left, then right, f32 each, for kind 5 then left and right of the second input, then the notes, then the moves. state, part of a file: the bytes, up to 16 MB
```

A note is 16 bytes: `u32` the frame in this audio, `u32` the key, `f32` the velocity and `u32` 0. Velocity 0 lets the key go.
Notes are in order of frame, and the answer has none. Instruments get silence as audio, and those without an audio input
ignore it. The companion's first version answers `hello` without `notes` and refuses instruments; the page then asks for a
newer one.

A move is 16 bytes: `u32` the frame in this audio, `u32` the setting, `f64` the value from 0 to 1. Moves stand together by setting, in
order of frame, at most one on a frame. The setting runs straight from one to the next, and is steady before the first and
after the last. The companion passes this on in pieces of 512 frames. A setting with moves does not follow its knob, and one
that the plugin does not have does nothing. A companion that answers `hello` without `settings` knows neither moves nor the two requests
about settings.

A setting from 2³¹ on is a MIDI controller for an instrument: 2³¹ plus 1 is modulation, plus 128 is the pressure of the keyboard, plus 129 is pitch bend with 0.5 in
the middle. The other numbers are those of VST3's `ControllerNumbers`. VST3 has no such messages, so the companion asks the plugin
which of its settings each controller moves (`IMidiMapping`) and moves that. One the plugin does not name does nothing, and a
lane for the same setting has the say. The wheel stays where the last move left it. A companion that answers `hello` without
`wheels` ignores them.

`follow` moves what the window shows and is answered at once, without waiting for the plugin. A knob that a hand holds stays where it
is, and what the plugin says while it is moved this way is no edit. In some plugins the sound follows the window, so the next audio
gives every lane of a moved knob its value again. A companion that answers `hello` without `hands` knows neither `follow` nor `touch` and
`release`, and its edits have no value.

Audio frames are answered with audio frames; sending a state is answered with `{"re":…}`. The state saved in a project is
the VST3 component state exactly as the plugin gave it, which is also what an Ableton set holds. Settings from the VST2 version
are wrapped the way Steinberg's kit describes; a plugin that does not accept them gives an error.

A page may have 64 plugins open and 32 audio frames waiting per plugin. Everything that a page opened is closed with its
connection.

## The second input

`open` says with `side` whether a plugin has a second audio input with one or two channels, such as the sidechain of a compressor.
It is off until `listen` switches it on, because many plugins listen to it as soon as it is there. From then on the page
sends audio of kind 5. Audio of kind 1 gives silence to that input, and so does kind 5 before `listen`. A mono input gets
the average of both sides. The answer is stereo in both cases. A companion that answers `hello` without `sides` knows neither kind 5 nor
`listen`, nor the clock below.

## The clock

The head of an audio frame has one tempo and one signature. Where they change within a song, four settings from 2³¹ + 2¹⁶ on tell the
plugin more: the tempo, the beat (a quarter note, counted from the start of the song), the beat on which the bar began, and the beats of a bar.
They stand behind all other moves, all four with the same frames, the first on frame 0. Here a value holds until the next one. The companion
cuts the audio there, so a plugin has the right values at the start of every piece it gets. While the tempo glides, the page sends a point
every 512 frames of the song. `web/plugin-clock.js` works them out.

A bar lasts from a quarter of a beat (1/16) to 64 beats, in the head and in the clock. A companion that answers `hello` without `shortBars`
refuses a bar below one beat, so the page tells it several bars of 3/16 as one.

## CLAP plugins

The companion also runs [CLAP](https://github.com/free-audio/clap) plugins, from version 1.0 of CLAP on. It needs only the headers of
CLAP, which are free under the MIT licence. The Windows program was built with mingw-w64 and tried under Wine, with the made-up plugins of
`test/rude_clap.cpp`. The part for macOS is written, but was never built or run.

A CLAP plugin gets a process of its own that says the same as that of a VST3 plugin (`src/clap.cpp`), so the protocol has nothing new and a
crash or a hang ends the same way. The files end in `.clap`. `clap_folders` of each system names where they lie, and those in
`CLAP_PATH` count too, with `;` between them on Windows and `:` elsewhere. The guide lists [the folders](../guide/plugins.md#clap-plugins). On a Mac a plugin is a bundle.
Only Linux gives plugins timers: elsewhere they have those of the system.

- **The id** of a CLAP plugin is a text of any length, while songs hold hexadecimal ids. The companion makes one with 32 digits: `434C4150`, the letters CLAP, and then the first
  12 bytes of the SHA-256 of that text. This must never change, because songs keep it. The page knows by the first eight digits what kind a plugin is.
  A plugin that is there as both has two ids, so a song keeps the one it was saved with.
- **Settings** go from 0 to 1 here, whatever their range in the plugin. Their numbers go up to 2³² there and to 2³¹ here, so large ones lose their
  highest bit, and take the next free number if that is taken. CLAP has no straight lines between values, so a moving setting gets a new one every 32 frames, and on the exact frame
  of each point.
- **Notes** are CLAP's own, or MIDI for plugins that only know that. Wheels, pedal and pressure are MIDI. A plugin that takes no MIDI gets the bend, two semitones
  each way, and the pressure as expressions of its notes.
- **The window** of a CLAP plugin and its sound share their settings. `follow` therefore does nothing, or it would change the sound: the knobs show the place that was made last,
  not the playhead.
- A second input always hears something in CLAP. Without `listen` it hears silence.
- Settings of a VST2 version are refused. Plugins that only change notes are not listed.

## Left out of the first version

Mono and surround, 64-bit samples, more than two inputs, preset browsing, Mac, an installer, signing,
and starting by itself.
