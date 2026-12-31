// Files of a person's own sounds: a ZIP like that of a song, with the list in sounds.json. See "Own sounds" in
// docs/architecture.md.
import { pack, PROJECT_ENTRY, unpack } from './bundle.js'

export const SOUNDS_FILE = /\.bloodsounds$/i
export const SOUNDS_ENTRY = 'sounds.json'
const MAX_JSON = 112 * 1024 * 1024

/** Puts a list of sounds as bytes of JSON into a Blob, with its recordings `{ rate, channels }` by id. */
export const packSounds = (json, samples) => pack(SOUNDS_ENTRY, json, samples)

/** The list in a file of sounds, and its recordings by id. Throws an Error for the user if it is no use. */
export function readList(json) {
  let list
  try {
    if (json.length <= MAX_JSON) list = JSON.parse(new TextDecoder().decode(json))
  } catch {}
  if (!Array.isArray(list?.sounds)) throw Error('It is damaged.')
  if (list.version !== 1) throw Error('It was made by a different version of Bloodline.')
  const listed = new Map()
  for (const item of Array.isArray(list.samples) ? list.samples : []) if (Number.isInteger(item?.id)) listed.set(item.id, item)
  return { list, listed }
}

/** Whether audio with so many `sides` is what the list says. */
export const asListed = (item, { rate, sides, frames }) => item?.rate === rate && item.channels === sides && item.frames === frames

/**
 * Reads a file of sounds. `sounds` has the text of a list for every sound on its own, with the recordings it uses, so that
 * the app can check each by itself. Throws an Error for the user if the file as a whole is no use.
 */
export async function readSounds(file) {
  const { json, samples } = await unpack(SOUNDS_ENTRY, file, PROJECT_ENTRY, 'This file holds a whole song, not sounds. Open it instead.')
  const { list, listed } = readList(json)
  // Audio that is not what the list says is left out, like audio that is missing.
  for (const [id, { rate, channels }] of samples) {
    if (!asListed(listed.get(id), { rate, sides: channels.length, frames: channels[0].length })) samples.delete(id)
  }
  const sounds = list.sounds.map((sound) => {
    const devices = Array.isArray(sound?.devices) ? sound.devices : []
    const used = new Set(devices.flatMap((device) => (Array.isArray(device?.samples) ? device.samples : [])))
    return JSON.stringify({ version: 1, sounds: [sound], samples: [...used].filter((id) => listed.has(id)).map((id) => listed.get(id)) })
  })
  return { sounds, samples, listed }
}
