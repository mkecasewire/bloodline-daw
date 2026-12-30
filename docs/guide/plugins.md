# Use VST3 effects

[First song and guide index](README.md) · [Mixing](mixing.md) · [Instruments](instruments.md)

Bloodline’s [built-in effects](mixing.md) run in the browser. To use a VST3 effect
installed on your Windows computer, run **Bloodline Companion** on that computer.
The editor has no command to load a web effect from a file.

## Connect the companion

1. Start **BloodlineCompanion.exe**. Click the project name in Bloodline and choose
   **Preferences**, then **Plugins**.
2. If the browser asks, allow Bloodline to reach apps on this computer. If the
   companion is missing, check that it’s running and click **Look again**.
3. Click **Show a code**. Copy the six digits from the companion’s window into
   **Code** and click **Pair**. Use **Show a new code** if you need another one.
   The browser remembers the pairing.
4. Wait for the scan. The panel lists any files it couldn’t open. After installing
   another plugin, click **Look for new plugins**. Click **Close** to return to the song.

## Put an effect on a track

1. Click **FX** on an ordinary track, then **+ Add** and **VST3 plugin…**.
   **Connect** opens the Plugins preferences if you still need to pair.
2. Type part of the name or maker to narrow the list. Use **More** and **Back**
   to change pages. Click an effect to add it or **Cancel** to leave the list.
3. Adjust the sound in the plugin’s own window. To get back to it, select the
   effect in the chain and click **Open its window**. The project remembers
   the settings. Use **On** to bypass it or **Remove** to take it out of the chain.

Only VST3 effects appear here. For instruments use the [Instrument panel](instruments.md).
Groups, returns and Main can use built-in effects only.

## Check the sound before exporting

The companion processes the track ahead of playback. While it works you may hear
the track without the plugin. Wait for the panel to say the track plays through it.
If the plugin stopped unexpectedly, try **Open its window** to restart it.
An effect that rings on for more than ten seconds after the last clip gets cut off.

Without the companion, Bloodline can play a matching result stored in this browser.
Changing the sound going into the plugin can make that result unusable. The browser
can also clear it. A saved project file doesn’t include this stored sound.
To share exactly what you hear, [export a WAV](export.md) while the effect is working.
