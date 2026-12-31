// A made-up set as large as those of people who have worked on one song for years.
import { madeUpSets } from './sets.mjs'

const between = (xml, tag) => xml.slice(xml.indexOf(`<${tag}>`) + tag.length + 2, xml.lastIndexOf(`</${tag}>`))
// The outermost clips of a track, one after another.
const later = (clips, beats) => clips.replace(/(<(?:Midi|Audio)Clip [^>]*Time="|<Current(?:Start|End) Value=")([-\d.]+)/g, (_, head, beat) => head + (Number(beat) + beats))

/** A set of Live 12 with `tracks` tracks and about `bytes` of XML. The clips of the small sets come again and again in it. */
export function largeSet(bytes, tracks = 200) {
  const small = [...madeUpSets()].filter(({ name }) => name.startsWith('Live 12'))
  const parts = small.flatMap(({ xml }) => between(xml, 'Tracks').match(/<(MidiTrack|AudioTrack) .*?<\/\1>/gs) ?? [])
    .filter((track) => /<Events><(Midi|Audio)Clip /.test(track))
  const made = []
  for (let i = 0; i < tracks; i++) {
    const track = parts[i % parts.length]
    const at = track.search(/<Events><(Midi|Audio)Clip /) + '<Events>'.length
    const end = track.indexOf('</Events></ArrangerAutomation>', at)
    const clips = track.slice(at, end)
    const list = []
    const room = bytes / tracks - track.length
    for (let n = 0, size = 0; size < room; n++) size += list[list.push(later(clips, n * 64)) - 1].length
    made.push(track.slice(0, at) + list.join('') + track.slice(end))
  }
  const [{ xml }] = small
  return xml.replace(between(xml, 'Tracks'), () => made.join(''))
}

/** A set of one track with one clip of `count` notes, which begin in no order. */
export function longClip(count) {
  const value = (name, x) => `<${name} Value="${x}" />`
  const notes = Array.from({ length: count }, (_, i) => `<MidiNoteEvent Time="${(i * 17.25) % count}" Duration="0.25" Velocity="${1 + (i % 127)}" OffVelocity="64" />`)
  const clip = `<MidiClip>${value('CurrentStart', 0)}${value('CurrentEnd', count)}<Loop>${value('LoopStart', 0)}${value('LoopEnd', count)}${value('LoopOn', false)}</Loop>${value('Name', 'Long take')}<Notes><KeyTracks><KeyTrack><Notes>${notes.join('')}</Notes>${value('MidiKey', 60)}</KeyTrack></KeyTracks></Notes></MidiClip>`
  return `<Ableton><LiveSet><Tracks><MidiTrack Id="1"><DeviceChain><MainSequencer><ClipTimeable><ArrangerAutomation><Events>${clip}</Events></ArrangerAutomation></ClipTimeable></MainSequencer></DeviceChain></MidiTrack></Tracks></LiveSet></Ableton>`
}
