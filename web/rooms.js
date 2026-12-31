// The measured rooms of this browser, each with the sound output it was measured with. `web/room-check.js` measures one.
// The setting `rooms` is a list of `{ name, on, left, right, curves, output, unseen }`, the one used last first. `output` is
// `{ id, name }` or null if the browser did not tell. `unseen`: also use it while the browser does not tell. The ids and names
// of outputs stay in the settings and the panel: never put them in a message or a log.
import { roomBands, roomState } from './room.js'

/** What `app_room` hears: rooms were measured, but none with this output. Below it are the numbers of `roomState`. */
export const ELSEWHERE = 3
export const MOST_NAME = 40

const OTHER = 'The sound goes to another output, so your room is not evened out. Back at the speakers it is again. If these are the speakers, open Check your room… and say so.'
const ASK = 'Your room is not evened out now. Open Check your room… and say whether you hear the speakers you measured.'

const nameOf = (name) => (typeof name === 'string' && name.trim().slice(0, MOST_NAME)) || 'My room'
const outputOf = (output) => (typeof output?.name === 'string' && output.name ? { id: String(output.id ?? ''), name: output.name } : null)

function saved(settings) {
  const list = settings.get('rooms')
  // Before there were several, `room` was the only one, and it did not know its output. It stays for an older version of the app.
  return (Array.isArray(list) ? list : [{ ...settings.get('room'), unseen: true }])
    .filter((room) => roomState(room) > 0)
    .map((room) => ({ ...room, name: nameOf(room.name), output: outputOf(room.output), unseen: room.unseen === true }))
}

/** `onChange(state, bands)` hears what `app_room` and `evenOut` get, and `say(text)` why it is off, or an empty text once it is not. */
export function createRooms({ settings, onChange, say }) {
  const rooms = saved(settings)
  // Undefined until the browser was asked, null if it does not tell.
  let output
  let here
  let told = false
  let watcher = null
  let sent = ''

  const save = () => settings.set('rooms', rooms)
  const state = () => (!rooms.length || output === undefined ? 0 : here ? roomState(here) : ELSEWHERE)

  function match() {
    if (!output) return output === null ? rooms.find((room) => room.unseen) : undefined
    const { id, name, twins } = output
    // Browsers can give an output another id. A name that two outputs have says nothing.
    return rooms.find((room) => id && room.output?.id === id) ?? (twins ? undefined : rooms.find((room) => room.output?.name === name))
  }

  function update() {
    here = match()
    if (here && output && (here.output.id !== output.id || here.output.name !== output.name)) {
      here.output = outputOf(output)
      save()
    }
    if (here) {
      if (told) say('')
      told = false
    } else if (output !== undefined && !told && rooms.some((room) => room.on === true)) {
      told = true
      say(output && rooms.every((room) => room.output) ? OTHER : ASK)
    }
    // Browsers report devices often, and each change of the bands is a short fade.
    const now = [state(), here ? roomBands(here) : null]
    if (JSON.stringify(now) !== sent) onChange(...now)
    sent = JSON.stringify(now)
    watcher?.()
  }

  /** Ties a room to where the sound goes now. */
  function tie(room) {
    if (output) room.output = outputOf(output)
    else room.unseen = true
    rooms.splice(0, rooms.length, room, ...rooms.filter((other) => other !== room))
  }

  function changed() {
    save()
    update()
  }

  return {
    state,
    list: () => [...rooms],
    /** The room for the output that is heard now, or undefined. */
    here: () => here,
    /** Where the sound goes, as `{ id, name }`, or null if that is not known. */
    output: () => outputOf(output),
    /** `listener()` hears of every change; null ends that. */
    watch(listener) { watcher = listener },

    /** The sound goes to `next`, as `onOutput` of `web/output.js` says it. Without any output nothing changes. */
    follow(next) {
      if (next === undefined) return
      output = next
      update()
    },

    /** Changes the name, or whether the room is evened out. */
    change(room, { name = room.name, on = room.on }) {
      room.name = nameOf(name)
      room.on = on === true
      changed()
    },

    /** The person says that these are the speakers of this room. */
    use(room) {
      tie(room)
      changed()
    },

    /** Keeps `{ left, right, curves }` measured with the output of now, in `room` or else in a new one. `unseen` as above. */
    measured(found, room, unseen) {
      const names = rooms.map((other) => other.name)
      let name = 'My room'
      for (let i = 2; names.includes(name); i++) name = `My room ${i}`
      room = Object.assign(room ?? { name, on: false, output: null, unseen: false }, found)
      room.unseen ||= unseen
      tie(room)
      changed()
      return room
    },

    remove(room) {
      rooms.splice(rooms.indexOf(room), 1)
      changed()
    },
  }
}
