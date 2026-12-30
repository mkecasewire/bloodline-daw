# Bring plugins over from Ableton Live

[Files and formats](files.md) · [Mixing](mixing.md) · [Saving and backups](storage.md)

**Save a copy** of the song you have open. Importing a Live set replaces it.
Keep the original set and its recordings too.

## Before you import

1. If you have the VST3 effects on a Windows computer, start Bloodline Companion there and open Bloodline on the same computer.
2. Click the project name and choose **Preferences**, then **Plugins**. Pair with the companion and let it finish looking for effects. You can still import without it.
3. Choose **Import from Ableton…** from the project menu. Pick the `.als` file and use **Choose folder…** to find the recordings.
4. Click **Import**. Check the report before closing it. Use **More** and **Earlier** for longer lists.

## Read the report

- **On** means the companion listed the matching VST3 effect and it was on in Live. An effect that was off stays off. Click **FX** on its track to check its settings and processing status. Give the companion time to process the track before exporting.
- **Missing VST3** means no installed effect matched its class ID. Two plugins with the same name can be different. The slot keeps the name and settings with the effect off.
- **Replaced by VST3** means one effect matched the VST2 name and maker. Bloodline uses the converted settings only if the replacement accepts them and supplies a new state. Otherwise it starts at its defaults. Listen and compare with Live.
- **Instrument** or **rack** means the plugin stays off. The companion cannot play plugin instruments or recreate the parallel paths of a Live rack. Export those sounds as audio in Live if you need them.
- Damaged settings and settings that exceed the project's limit cannot be recovered from the imported song. A chain holds up to 16 effects. Check the report for anything left out.

## If you install the plugin later

Open **Preferences**, choose **Plugins** and click **Look for new plugins**.
Open **FX** and select the missing effect. For a matching VST3 effect, switch it on.
For an unresolved VST2 effect, **Use VST3 defaults** appears when exactly one VST3
replacement matches. Click it, then turn the effect on. To try converting the original
VST2 settings, import the Live set again with the companion connected.

Choose **Save a copy** to keep the plugin slots in a `.bloodline` file. It stores
the settings, including the original VST2 data, but it cannot install plugins.
To share the sound with someone who does not have the same effects, [export a mix](export.md).
