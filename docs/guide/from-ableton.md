# Coming from Ableton Live

[First song and guide index](README.md) · [From Ableton Live](ableton.md) · [Keyboard and mouse shortcuts](shortcuts.md)

This page maps the words and keys you know from Ableton Live to Bloodline, summarises what an
import brings across, and notes what works differently.

![Open Play and write › Clip launcher in the project menu for the equivalent of Session View.](from-ableton.png)

## Words

| In Ableton Live | In Bloodline |
| --- | --- |
| Session View | [Clip launcher](launcher.md) (**G**) |
| [Arrangement](words.md#arrangement) View | [Arrangement](arrangement.md) |
| Scene | Row in the [clip](words.md#clip) [launcher](words.md#launcher) |
| Clip slot | Cell in the clip launcher |
| Main (or Master) | **Main** |
| [Return track](words.md#return-track) | Return |
| Group [track](words.md#track) | Group |
| Warping | **Follow tempo** on an audio clip |
| Locators | Named parts above the ruler |
| [MIDI](words.md#midi) clip | Note clip |
| Piano roll | Note editor |
| Drum Rack | Drum machine (16 pads per kit) |
| Simpler / [Sampler](words.md#sampler) | Sampler |
| Operator | FM [synth](words.md#synthesiser) (or Synth for one wave) |
| Audio [Effect](words.md#effect) Rack | Effects chain with macros (or a group for parallel chains) |
| MIDI Effect | Effects on notes, before the instrument |
| Clip [gain](words.md#gain) [envelope](words.md#envelope) | **Level line** on an audio clip |
| Follow Actions | **What follows…** on a cell or row |
| Capture MIDI | **Keep what I just played** (**Shift+R**) |
| Consolidate | **Edit › Join** (**Ctrl+J**) |
| [Freeze](words.md#freeze) / Flatten | **Freeze and flatten › Freeze** / **Flatten to audio** |
| Collect All and Save | **Save a copy** (`.bloodline` includes used audio) |

## Keys

On a Mac, use **Command** for Ctrl and **Option** for Alt. You can change any shortcut in
**Preferences › Keyboard**.

| Action | Live → Bloodline |
| --- | --- |
| Play or stop | Space → Space |
| Continue from stop | Shift+Space → Shift+Space |
| Go to start | Stop or 1 → Home |
| [Loop](words.md#loop) selection or toggle loop | Ctrl+L → Ctrl+L |
| Record | F9 → R |
| Capture MIDI | Ctrl+Shift+C → Shift+R |
| Session / Arrangement | Tab → G (clip launcher) |
| [Mixer](words.md#mixer) view | M (some versions) → M |
| Split clip | Ctrl+E → Ctrl+E |
| Consolidate / Join | Ctrl+J → Ctrl+J |
| Duplicate | Ctrl+D → Ctrl+D |
| Cut / Copy / Paste | Ctrl+X / Ctrl+C / Ctrl+V → same |
| Undo / Redo | Ctrl+Z / Ctrl+Y → Ctrl+Z / Ctrl+Shift+Z or Ctrl+Y |
| Delete | Delete / Backspace → same |
| Rename clip or track | Ctrl+R → F2 |
| New audio track | Ctrl+T → Alt+T |
| New MIDI / instrument track | Ctrl+Shift+T → Alt+Shift+T |
| [Automation](words.md#automation) lane focus | A → A (track lane) or L (clip level line) |
| Find command, track, clip or file | Ctrl+F → Ctrl+K |
| Draw mode in note editor | B → D (Select is V) |
| Zoom to fit song | W or H → W |
| Zoom to selection | Z → Z (back: Shift+Z) |
| Zoom in / out | + / - → + / -, also with Ctrl |
| Save project | Ctrl+S → Ctrl+S (downloads `.bloodline`) |
| Open project | Ctrl+O → Ctrl+O |
| Preferences | Ctrl+, → Gear button, or Ctrl+K then Preferences |

## Clips from packs

Drop an `.alc` file on a track or a launcher cell to put its clip there, or below the tracks to bring its instrument and
effects too. See [Drop a Live clip](ableton.md).

## What an import keeps and skips

To open an `.als` file, choose **Import › Import from Ableton…** in the project menu, then **Open one set…**. Or drop the
whole project folder on the page. See [From Ableton Live](ableton.md) for the full table and
every detail.

- **Keeps:** tracks, groups, returns, colours, volume, [pan](words.md#pan), [mute](words.md#mute), [solo](words.md#solo), [sends](words.md#send) (including pre-[fader](words.md#fader) and return-to-return), track [delay](words.md#delay) (up to 200 ms), locators as named parts, [tempo](words.md#tempo) and [time signature](words.md#time-signature) changes, warped and unwarped clips, note clips with [pitch](words.md#pitch) bend, modulation, pressure and sustain, Session View rows and follow actions, racks with macros (up to 4 deep), Drum Racks, Simpler/Sampler (including multisample zones), common MIDI and audio effects, Operator/Analog/Wavetable approximations, automation (volume, pan, sends, devices, VST3 [plugins](words.md#plugin), and matching VST2 plugins), clip gain/pitch envelopes, and [sidechains](words.md#sidechain).
- **Skips or changes:** Live devices with no counterpart here, VST2 plugins without a matching VST3 version, the **Quantize** and [**Velocity**](words.md#velocity) of [grooves](words.md#groove) on recordings, time signatures with more than 16 notes in a [bar](words.md#bar) (like 17/8), some curves in automation (turned into a few straight lines close to the curve), warp modes (each becomes the nearest of four stretch settings), warped clips moving faster or slower than 4x their recording, and muted notes or clips.

After importing, **Project › What the import changed…** keeps the full report of what came in,
what changed and what was left out.

## Tidy up an imported song

**Project › Tidy up…** in the project menu looks through the whole song and lists what it does not need:

- empty tracks and groups, and returns that nothing is sent to;
- clips that are behind others and never heard;
- effects that are switched off or change nothing, such as an equaliser with every band flat;
- gaps and overlaps under 5 ms between audio clips;
- [stereo](words.md#stereo) files that have the same sound on both sides. The track then uses a [mono](words.md#mono) file, which takes half the space.

Each line says whether the song sounds the same without it. Only closing a gap changes the sound, by as much as was missing. Tracks with
automation, and tracks that another one listens to, are never on the list. An empty track with an instrument or effects is listed, but not
ticked, because you may have prepared it.

Below that, each track gets a kind: drums, bass, [chords](words.md#chord), melody, voice or effects. Bloodline guesses it from names, files, instruments and
notes; it does not listen to the audio, so check the list. Click a kind, a name or a colour to change it. Tracks with names of their own
keep them unless you tick them. You can also put the tracks in that order and into a group for each kind.

**Tidy up** does everything that is ticked at once, and one **Ctrl+Z** brings it all back.

## What works differently

- **Your songs live in the browser.** They are saved as you edit, and **Project › Songs…** in the project menu lists them. Choose **Save a
  copy** to download one as a `.bloodline` file with its audio, or [back up all of them](storage.md) in one file.
- **Short menus and command search.** No menu has more than twelve lines. Entries with **›** open
  more lines beside them. Press **Ctrl+K** to find commands, tracks, clips and files; it also shows
  which menu holds a command.
- **Audio stretching.** Each clip has one of four settings: **Full** (like **Complex**), **Drums** (like [**Beats**](words.md#beat)), **Voice** (like
  **Tones**) and **Tape** (like **Re-Pitch**). To move one hit, double-click the large [waveform](words.md#waveform) and drag the
  [beat mark](time.md). Clips and launcher loops that follow the tempo go along with jumps and slides.
- **Automation.** Drag the round handle between two points to bend a line. Clip gain uses **Level line** on
  the audio clip (up to 32 points).
- **Plugins.** VST3 plugins run through **Bloodline Companion**, which you can [download](plugins.md) for Windows, macOS and Linux.
  VST2 plugins do not run. A plugin can listen to one sidechain track only.
  In a launcher cell that Bloodline prepared, the sidechain repeats with the cell.
- **Limits.** Up to 256 tracks, groups and returns, 16 effects per track chain, 8 macros per track
  (each moving up to 16 settings), 200,000 notes, and 100 undo steps.
- **Exporting the launcher.** **Export…** renders the arrangement without the clip launcher. Use
  **Capture** in the launcher to write a live performance onto the arrangement first.
