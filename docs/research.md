# Research: what to build, and why

December 2026. Claims about other products link to a source. Design decisions and effort judgements are ours. Items
marked † are common knowledge about DAWs or browsers that we did not check against a source. We read sources for behaviour only:
Bloodline uses its own names, artwork, colours and icons.

## What modern DAWs include

| Area | Table stakes † | Distinctive |
|---|---|---|
| Timeline | tempo, time signature, loop, markers, metronome, snap, zoom | whole-session overview bar in [Fender Studio Pro 8](https://www.soundonsound.com/reviews/fender-studio-pro-8) (formerly Studio One) |
| Tracks | audio, instrument, group, return, main | free placement of patterns in FL Studio † |
| Audio editing | import, trim, split, fades, clip gain, reverse, time-stretch | area edits across clips and envelopes in [Reaper](https://www.reaper.fm/); linked clip copies in [Bitwig 6](https://www.soundonsound.com/reviews/bitwig-studio-6) |
| Recording | arm, count-in, takes, comping | capture of what you played while not recording in [Logic](https://support.apple.com/en-kz/126835); take lanes with swipe comping in [Reaper](https://www.reaper.fm/) |
| MIDI | piano roll, velocity, quantise | per-note expression, new in [Pro Tools 2026.11](https://www.production-expert.com/production-expert-1/pro-tools-2026-11-adds-extensions-built-in-stem-separation-and-mpe); project-wide key in [Bitwig 6](https://www.soundonsound.com/reviews/bitwig-studio-6) |
| Mixing | volume, pan, mute, solo, meters, effects, sends, automation | independent automation clips in [Bitwig 6](https://www.soundonsound.com/reviews/bitwig-studio-6) |
| Project | undo, autosave, mix and stem export, file browser | stem separation in [Logic](https://support.apple.com/en-kz/126835), [FL Studio](https://rekkerd.org/fl-studio-2026-2-pitchhiker-pitch-correction-pressure-compressor-and-6-stem-separation/), [Pro Tools](https://www.production-expert.com/production-expert-1/pro-tools-2026-11-adds-extensions-built-in-stem-separation-and-mpe) and [Cubase 15](https://www.soundonsound.com/news/steinberg-cubase-15-arrives) |

Stem separation is becoming standard on the desktop. It is not on our roadmap: the basics come first.

## How the arrangement view works

Our reference is Ableton Live's Arrangement View: [arrangement](https://www.ableton.com/en/manual/arrangement-view/),
[mixing](https://www.ableton.com/en/manual/mixing/) and
[shortcuts](https://www.ableton.com/en/manual/live-keyboard-shortcuts/) manual pages. The rules below are Bloodline's.
On a Mac, Cmd replaces Ctrl unless noted.

### Layout

Top to bottom: transport bar, song map (the whole song in a thin strip, with a box around the visible part), ruler with the
loop bar, track lanes, main track fixed at the bottom. Track headers are on the right. The main track holds no clips.

### Clips

A clip has a **header** (a strip with its name) and a **body** (the waveform).

| Target | Action |
|---|---|
| Header, click | select the clip and put the start marker at its beginning; Shift+click or Ctrl+click adds or removes clips |
| Header, drag | move in time or to another track; all selected clips move together |
| Header, Ctrl+drag | copy |
| Left or right edge, drag | trim or extend, never past the ends of the source audio |
| Body, click | set the start marker there and clear the selection |
| Body or empty lane, drag | select a time range, across tracks if dragged vertically |
| Top corners of the body | drag to set fade length |
| Folded clip | click selects it as the header does; a drag from the upper part, with the name, moves it and one from the lower part selects time; Ctrl+drag copies from both, and a finger moves it from both |

- **Commands act on the selection.** With clips selected, they affect those clips. With a range selected, they affect only the
  part inside it, splitting clips at its edges.
- **Split** (Ctrl+E): cuts selected clips at the start marker, or cuts at both edges of a range.
- **Duplicate** (Ctrl+D): places the copy immediately after the selection and selects it, so repeated presses build a loop.
- **Delete** removes the selection and leaves a gap. Nothing ripples.
- **Overlap:** clips on one track never overlap. The dropped clip wins: what it covers is trimmed, split or removed when
  the mouse is released, as one undo step. During the drag, the covered part is shown dimmed.
- **Edges:** each clip gets 4 ms fades by default to prevent clicks. Its two fades cannot overlap.

### Transport and loop

- The **start marker** is where playback begins. The **playhead** is what is sounding now. They are drawn differently.
- Space plays from the start marker, or stops. Shift+Space continues from where playback stopped. Home moves the marker to 0.
- Clicking the ruler sets the marker; during playback, it also jumps there.
- Drag the loop bar to move it, or its ends to resize it. Ctrl+L sets it to the selection and turns looping on.

### Grid, zoom and scroll

- Grid spacing follows zoom by default; fixed values are available. Hold Alt (Cmd on Mac) while dragging to ignore the grid.
  Clips also snap to other clips' edges and the start marker.
- Ctrl+wheel and pinch zoom around the pointer. Shift+wheel scrolls sideways. Dragging the ruler sideways pans; vertically,
  it zooms. A press that moves less than 4 pixels is a click.
- Drag the box on the song map to move around. W, or a double-click on it, shows the whole song.
- Following the playhead pauses when the user scrolls or edits, and resumes when playback restarts.

### Where we differ from Live

| Difference | Why |
|---|---|
| Clicking a clip during playback moves the start marker, not the sound | users complain that [playback jumps to the clip they clicked](https://www.kvraudio.com/forum/viewtopic.php?t=500149&start=15) |
| Covered audio is previewed before a drop | users are [surprised when moving a clip cuts its neighbours](https://forum.ableton.com/viewtopic.php?t=39072); trims are non-destructive, but that is not obvious |
| Fade corners show on hover and selection, with no mode or shortcut | [finding the fade handles](https://forum.ableton.com/viewtopic.php?t=251900) depends on a key that changes with another setting |
| On lanes too short for a separate header, the whole clip is the header | small targets cause wrong actions; make the lane taller to select inside a clip |
| One ruler for seeking, panning and zooming, without a separate scrub strip | fewer thin strips to learn |
| Browser-reserved shortcuts are replaced | see below |

**A rule the project model needs:** clips start on beats but last for seconds. Raising the tempo moves starts closer
together, so neighbouring clips can overlap. Proposal: the later clip cuts off the earlier one in the engine plan, while
stored lengths stay unchanged, so lowering the tempo restores the original result.

## What the browser changes

| Limit | What we do |
|---|---|
| Audio arrives in blocks of 128 frames today, but the size may change; an uncaught error [silences the node permanently](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorkletProcessor/process) | read the block length each time; engine exports return failures and never trap; listen for `processorerror` and tell the user |
| `bl_plan` and `bl_sample_begin` may allocate on the audio thread | test large imports and rapid edits during playback |
| Audio needs a [user gesture](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay) to start | resume on the first click or key; show when audio is still off |
| Decoding needs the [whole file and resamples it](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData) to the device rate | store each sample's rate; resample if the project reopens at another rate |
| Decoded audio is large: 10 minutes of 48 kHz stereo is about 230 MB, before copies | decode one file at a time; warn before very large imports |
| [Formats vary](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Audio_codecs): MDN lists no Vorbis and only limited Opus support in Safari | recommend WAV, MP3 or FLAC; name the file in every decode error |
| Storage [can be evicted](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria), always the whole site at once. With tracking prevention on, Safari deletes it after seven days of browser use without a visit | call `navigator.storage.persist()`; handle quota errors on every write; show save state; add project file export early |
| Direct file access is [not available in every browser](https://caniuse.com/native-filesystem-api) | use the file picker, drag and drop, and downloads |
| Shared memory needs [special server headers](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer) | send messages instead, so any static host works |
| Trackpad pinch arrives as [Ctrl+wheel](https://developer.mozilla.org/en-US/docs/Web/API/Element/wheel_event) | treat both as zoom and block page zoom over the timeline |
| [Timers slow down](https://developer.chrome.com/blog/timer-throttling-in-chrome-88) in hidden tabs | the engine alone keeps time; save when the tab is hidden |
| Reported output latency is [an estimate](https://web.dev/articles/audio-output-latency) | use it to align the drawn playhead; recording will also need a manual offset |

**Shortcuts.** Chromium keeps new tab, new window, close, reopen tab and next/previous tab for itself
([version 120 source](https://chromium.googlesource.com/chromium/src/+/refs/tags/120.0.6099.109/chrome/browser/ui/browser_command_controller.cc)).
In a normal tab we therefore cannot use Ctrl+T, Ctrl+N, Ctrl+W, their Shift versions, or Ctrl+Tab. Add track becomes **Alt+T**, plus a
visible button. Ctrl+1 to Ctrl+9 are not on that list, but Firefox and Safari still need testing, so the page
that changes shortcuts refuses them too. An installed app window
[reserves none](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/ui/browser_command_controller.cc).
Shortcuts must not fire in text fields, and Tab must keep moving keyboard focus.

## What existing browser DAWs leave open

- **BandLab** is [removing its Studio from the free plan](https://bedroomproducersblog.com/2026/12/25/bandlab-studio-no-longer-free/).
  The change is live in some regions and starts rolling out everywhere else on 22 January 2027. Opening old projects will need a subscription.
- **openDAW** is the strongest free alternative: [AGPL, no signup](https://github.com/andremichelle/openDAW), with many
  instruments and effects. A [review](https://bedroomproducersblog.com/2026/08/22/opendaw-review/) notes that clearing
  browser data can erase projects; it offers project file export.
- **Soundation and Amped Studio** cap free projects at 10 and 5, according to
  [a competitor's comparison](https://www.audiotool.com/compare). Its publisher, **Audiotool**, says it has no caps.
- **Narrower open source tools:** [signal](https://github.com/ryohey/signal) (MIDI, MIT),
  [GridSound](https://github.com/gridsound/daw) (AGPL) and [Wavacity](https://github.com/ahilss/wavacity) (Audacity in the
  browser, GPL).

The opening is a DAW that is free, needs no account, keeps work on the user's machine, and feels familiar to an arrangement-view user
within minutes. openDAW already covers the first three, so **speed and clarity of arranging must be the difference**. A
longer feature list will not be.

Bloodline is MIT licensed. Do not copy code from the AGPL or GPL projects.

## Roadmap

1. **Tracks, clips, playback.** Add, rename, reorder and delete tracks; volume, pan, mute, solo, meters; import by drop or
   picker; move, trim, split, duplicate and delete clips; grid, zoom, loop, tempo, metronome; undo; autosave; demo song; WAV export.
   *Unlocks: making and sharing a loop-based arrangement.*
2. **Safe projects and faster editing.** Project files with audio included, fade and gain handles, range editing across
   tracks, copy and paste, markers, shortcut help.
   *Unlocks: trusting Bloodline with real work and moving it between machines.*
3. **Recording.** Microphone input, arm, count-in, latency offset, then takes.
   *Unlocks: songs with vocals and live instruments.*
4. **Mixing.** Equaliser, compressor, reverb, delay, return tracks, groups, then automation.
   *Unlocks: a finished mix without another program.*
5. **Notes and instruments.** Note clips, piano roll, a sampler and a synth, MIDI keyboards where the browser
   [supports them](https://caniuse.com/webmidi).
   *Unlocks: writing music from scratch.*
6. **Time and pitch.** Stretch clips to the tempo and change pitch.
   *Unlocks: mixing loops of different tempos, and changing tempo late in a song.*

VST3 plugins run in a [companion app](design/companion.md) next to the browser.

Not planned: accounts, live collaboration, stem separation.
