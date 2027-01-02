# Questions and answers

[First song and guide index](README.md) · [Sound problems](sound.md) · [Recording](recording.md) · [Saving and backups](storage.md)

Something is silent, late or gone? Press **Ctrl+K** and type what you see or hear, such as "silent", "crackle", "late" or
"gone". The answers are on this page. The buttons open the place in the app. If one needs a [clip](words.md#clip) or a [track](words.md#track) first, the line at the
bottom left says so.

## I hear nothing

Press **Play**. If Bloodline knows the reason, it says so at the top of the page or at the bottom left. If it says nothing, look
at the two dark bars beside **Main** at the bottom right. These are the meters, and they light up with the sound.

- **They move:** the song plays, but the sound does not reach your ears. Turn up your computer, check that the browser tab is not [muted](words.md#mute), and
  choose the right output in [Preferences: Audio](app).
- **They stay dark:** nothing plays at this place. Click the numbered ruler above a clip and press **Play** again. The slider beside
  **Main** must not be at **Off**.

## One track is silent

Look at the word beside the track's name.

- **Muted:** click the lit **M** on the track.
- **Silent:** another track is on [solo](words.md#solo), or the group of this track is muted. Press [Clear solo on all tracks](app), or click **M** on the group.
- **No word:** play a clip on the track and watch its meters. If they stay dark, turn up its volume. On a track with notes, open the
  [Instrument of the track](app). A drum kit only plays notes that have a drum.

## I hear only one side

Play the song and look at the two bars beside **Main** at the bottom right.

- **Both move:** the song is fine. Check the plug and the balance in your computer's sound settings.
- **Only one moves:** play one track at a time with **S** to find the one that does it. Drag its short slider to **C**, the middle.
- **It is a recording from one microphone:** select its clip and press [Edit audio: Make mono](app). For the next take, arm the track with
  **●** and look at the input in the Recording panel. If it says **Inputs 1 + 2**, click it and choose just the one you use.
- **The bottom line has a red button such as "Only the left side":** you switched to one side to listen. Click it to hear both.

## The sound crackles or breaks up

- **The bars beside Main have a red mark on top:** the song is too loud, see "The sound is harsh and distorted" below.
- **It happens at a different place each time:** your computer cannot keep up. Play the song and open [What is heavy?](app).
  Press [**Freeze**](words.md#freeze) beside the first line of the list, and close other programs and tabs.
- **It is always at the same place:** the crackle may be in the recording itself. Play that clip alone with **S**, and record it again if you must.

## There is a click where a clip begins or ends

The clip is cut in the middle of a sound. A very short fade takes the click away.

- Select the clip and press [Longer fade in](app) for a click at its start, or [Longer fade out](app) for one at its end.
- If two clips touch there, select both and press [Crossfade, or remove the crossfade](app).

## The sound is harsh and distorted

- **The bars beside Main have a red mark with an exclamation mark on top:** the mix is too loud. Pull down the slider beside **Main**, press
  [Reset the peaks of the mixer](app) and play the song again. If the mark comes back, it is still too loud.
- **Only one track is harsh:** press **S** to hear it alone and open the [Effects of the track](app). Switch the [effects](words.md#effect) off one at a time with
  **On** until it sounds clean, and turn that one down.
- **It is a new recording:** the microphone was too loud, and turning the track down does not help. Turn the input down on your device, try it
  with [Check microphone](app), and record again.

## I hear a tick on every beat

That is the [metronome](words.md#metronome). Press [Metronome on or off](app), or change its sound and volume in [Metronome sound and level…](app). It is never
part of an exported file.

## The sound comes from the wrong speakers

Open [Preferences: Audio](app) and choose your speakers or headphones. If you see **Show my devices**, press it first and allow the
microphone: browsers only name the devices after that. If you cannot choose there, choose the output in your computer's sound settings.

## The song goes round and round

The [loop](words.md#loop) is on. It repeats the part under the bar named **Loop** above the ruler. Press [Loop on or off](app). If just one part repeats while the
rest goes on, it comes from the
clip [launcher](words.md#launcher). Open the [Clip launcher or arrangement](app) and press [Launcher: All back to the song](app).

## A track gets louder or quieter by itself

- **Its volume slider moves or is blue:** it follows [automation](words.md#automation), a line you can draw or record. Select the track and press
  [Show or hide automation](app) to see it. To set the volume by hand again, right-click the slider and choose **Delete automation**.
- **The slider stands still:** an effect does it. Open the [Effects of the track](app) and look for a [compressor](words.md#compressor). If a track is chosen under
  [**Sidechain**](words.md#sidechain), it turns this one down whenever that track plays.
- **Only one clip changes:** it has a fade or a [level line](arrangement.md).

## The microphone does not work

1. Press **●** on an audio track. If the browser asks, allow the microphone.
2. If the panel says that the input could not be opened, read the line at the bottom left. If you once said no, allow the microphone in the
   browser's settings for this page. Then press [Try opening the microphone again](app).
3. If the wrong device is open, press [Choose microphone](app).
4. Speak. The meter beside the track's name in the panel should move. [Check microphone](app) tells you if you are too quiet or too loud.

## My recording is silent

Look at the new clip.

- **You see a wave:** the recording is fine and something else is silent. Read "One track is silent" above.
- **You see a flat line:** nothing came in. Arm the track with **●**, press [Choose microphone](app) and pick the right one. Check the mute
  switch on the microphone, then try it with [Check microphone](app) before you record again.

An interface with several plugs has a number for each. Click **Input 1** in the Recording panel to choose the one you use.

## I hear my own voice late

A computer needs a moment to play back what it hears. You can make it shorter.

- Use headphones with a cable. Wireless ones add a long [delay](words.md#latency).
- Press [Leave out effects that add delay while playing by hand](app). It only changes what you hear while recording, not the song.
- If your [audio interface](words.md#audio-interface) can play the microphone straight to your headphones, use that and turn **Hear yourself** off in the Recording panel.

The Recording panel shows how late you hear yourself. A late voice in your ears does not make the recording late.

## My recording lies too late in the song

- **For the next takes:** stop the song, arm the track with **●** and press **Measure delay** in the Recording panel. Hold the microphone near a
  speaker. Bloodline then puts new recordings in the right place.
- **For the take you have:** select its clip and press [Move clips a little earlier](app) until it fits.

## I hear an echo or a howl when I record

The microphone hears your speakers. Use headphones, or turn **Hear yourself** off in the Recording panel.

If you hear yourself twice in headphones, your audio interface plays the microphone too. Turn one of the two off.

## I played something good but did not record it

If you played notes, on a [MIDI](words.md#midi) keyboard or the computer's keys, press [Keep what I just played](app). Bloodline remembers the notes of the last
five minutes until you close or reload the page. It does not remember sound from a microphone.

## My keyboard plays nothing

1. Select a track with an instrument, or press [Add instrument track](app).
2. Open [Play an instrument](app). Press the letter **A** on your computer. If you hear a note, the track is fine.
3. For a MIDI keyboard, press **Use a MIDI keyboard** in that panel and allow it if the browser asks. The panel names the keyboard once it is
   connected. Close other music programs, because some keep the keyboard for themselves.
4. If the letters play and the MIDI keyboard does not, try Chrome, Edge or Firefox. Safari cannot use MIDI keyboards.

## The letter keys play notes

The piano panel is open, so the letters play the instrument. Press **Esc** or close the panel, and the shortcuts work again. All of them are
in [Keyboard and mouse shortcuts](app).

## My plugin does not show

- [Plugins](words.md#plugin) need the Bloodline Companion, a small program for Windows, Mac and Linux. [Preferences: Plugins](app) says whether it is running and how to get it.
- Only VST3 and CLAP plugins work. A plugin that you have only as VST2 or Audio Unit does not show.
- Did you install it just now? Press **Look for new plugins** on that page. Below it stand the files that could not be opened.
- In the list of plugins, press **Hidden** to see if you hid it.

## A plugin in my song is silent

Open [Preferences: Plugins](app) first. If the companion is not running, start it and wait until the plugins have loaded.

- **The plugin is not on this computer:** [Missing plugins…](app) lists every one, and you can choose another in its place.
- **Bloodline says that it stopped:** press **Try again** in that message.
- **It is there but still silent:** open its own window and choose a sound. Some plugins start empty.

## My song is gone

Do not clear anything in the browser. Songs are kept in one browser, at one address.

1. Open [Songs…](app). Your song is there if you only started another one.
2. If not, are you using the same browser, the same profile and the same address as before? A private window forgets its songs when you close it.
3. If you have a `.bloodline` or `.bloodbackup` file, choose [Open file](app).

If the browser's data was cleared, only such a file can bring the song back. Make one now with [Back up all songs…](app).

## A track or a clip is gone

- **It was there a moment ago:** press [Undo](app). [Undo steps…](app) lists the last hundred things you did.
- **You may be looking at another place:** [Show the whole song](app) brings all clips into view.
- **Tracks can be hidden:** press [Show all tracks](app). A folded group also hides its tracks: click the triangle beside its name.
- **It went missing earlier:** [Earlier versions…](app) keeps older states of the song. Restoring one keeps the present one in the list too.

## A clip is there but its recording is missing

The clip still shows its wave and says **Recording is missing**, and plays nothing. When you open the song, a line at the top says that an audio file is missing from storage. The
browser may have cleared it, or the page closed before it was stored.

- Import the same file again with [Import audio](app) and put it in the place of the clip.
- If you have a saved copy of the song, open it with [Open file](app). It holds its recordings.
- [Earlier versions…](app) do not help if the browser cleared the sound, because they use the same recordings.

## I cannot change a track

- **A snowflake stands beside the name:** a frozen track plays finished sound, so its clips and effects are locked. Select it and press
  [Unfreeze track or its tracks](app).
- **You are recording:** press **Space** to stop first.
- **A slider jumps back:** it is blue and follows automation. Right-click it and choose **Delete automation**.

## It says that my song is not saved

Keep the page open and press [Save a copy](app) first. The file in your downloads is then safe.

- **The song is open in another tab:** go on in the tab that you opened first, and close this one.
- **There is no room:** [Space: what the songs take…](app) shows what you can delete, and says what you lose.

## My song is quieter than other songs

Finished songs are made louder at the end. Open [Finish for release…](app), choose **Streaming** or **Loud**, press **Start** and compare
**Hear before** with **Hear after**. **Save WAV** makes the louder file, or an MP3 if you choose that **Format**, and your song stays as it was.

If the export says that it turned the song down, a few loud hits use up the room. Turn those down, or put a [**Limiter**](words.md#limiter) on **Main**.

## A part is missing in the exported file

The file holds what you hear when you play the song.

- **A track is missing:** press [Clear solo on all tracks](app) and check that its **M** is off.
- **The end is missing:** open [Export song or tracks as WAV…](app) and choose **Whole song**. **Loop** and **Selection** export only that part.
- **The message names missing audio files:** read "A clip is there but its recording is missing" above.

## Clips do not stay where I drop them

They jump to the lines of the [grid](words.md#grid), so that they start on the [beat](words.md#beat). Hold **Alt** while you drag to put a clip anywhere, or press
[Snap to the grid on or off](app).

A clip that you drop on another one takes its place there. Press **Undo** if that was not what you wanted.

## A recording does not fit the beat

A recording keeps its own speed. Select its clip.

- **It is a loop with a steady beat:** press [Fit to the song](app). If the line at the bottom left says that the [tempo](words.md#tempo) is not known, open
  [Tempo and pitch…](app), type the recording's tempo as **Original BPM** and the song's as **New BPM**, and press **Apply**.
- **It should follow when you change the tempo later:** turn on **Follow tempo** at the bottom.
- **The song should follow the recording:** open [Beats…](app) and choose **Tempo from this recording**.

## A line in a menu is grey

It cannot be used just now. Point at it, and the line at the bottom left says what it needs, often a clip or a track to work on. In
**Ctrl+K**, such a command is paler, and tells you the same when you choose it.
