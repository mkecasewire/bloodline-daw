// Who plays what: each MIDI keyboard and game controller that has a track of its own gets a `createLivePlay` for it, beside the
// one for the selected track. See "Several players" in docs/architecture.md. Which track that is, is decided in app/players.blood.

const KEY = 'players'
/** The most devices whose tracks are remembered. */
const MOST = 64
/** In what the app says, the selected track. */
const SELECTED = 0xffffffff
/** The names under which the notes of the two game controllers arrive. */
export const PADS = ['gamepad', 'gamepad 2']

const plain = (text) => text.replace(/[\t\n\r]+/g, ' ').trim()

/** What the browser says of a controller, without the numbers of its maker. */
const padName = (kind) => plain(kind.replace(/\s*\((?:[^()]|\([^()]*\))*(?:vendor|gamepad)(?:[^()]|\([^()]*\))*\)\s*$/i, '')) || 'Game controller'

/**
 * `make(track, each)` gives a new `createLivePlay` for a track, whose instrument bends `each` note on its own or not. `main` is the one
 * for the selected track. `tell(lines)` gives the app those that are connected, `kind, track, name of the track, name` with tabs between, and
 * `ties()` is what the app has for each of them, `track, name of the track`, and `tracks()` two numbers for each: the track it plays and
 * whether each note can bend there on its own. `song()` is the number of the open song.
 */
export function createPlayers({ settings, song, make, main, tell, ties, tracks }) {
  // Each device that is connected, by the name under which its notes arrive: `{ kind, unit, name }`. `unit` stays the same for a game
  // controller that becomes the first one.
  const here = new Map()
  // The names that are given out, so that two devices of one name are told apart for as long as they are there.
  const names = new Map()
  // The track that each device has for itself: 0 where nothing sounds, undefined for the selected one.
  const aimed = new Map()
  const hands = new Map()
  let order = []
  let told = null
  let toldSong

  const kept = () => {
    const saved = settings.get(KEY)
    return Array.isArray(saved) ? saved.filter((one) => typeof one?.device === 'string' && typeof one.name === 'string' && Number.isInteger(one.track)) : []
  }

  function nameOf(unit, wanted) {
    if (names.get(unit)?.wanted !== wanted) {
      names.delete(unit)
      const used = new Set([...names.values()].map(({ name }) => name))
      let name = wanted
      for (let n = 2; used.has(name); n++) name = `${wanted} (${n})`
      names.set(unit, { wanted, name })
    }
    return names.get(unit).name
  }

  function send() {
    const units = new Set([...here.values()].map(({ unit }) => unit))
    for (const unit of names.keys()) if (!units.has(unit)) names.delete(unit)
    const all = kept()
    // The controllers first.
    order = [...here.keys()].sort((a, b) => (here.get(a).kind || 3) - (here.get(b).kind || 3))
    const lines = order.map((id) => {
      const { kind, name } = here.get(id)
      const tie = all.find(({ device }) => device === name)
      return [kind, tie && tie.song === song() ? tie.track : 0, tie?.name ?? '', name].join('\t')
    })
    toldSong = song()
    const text = lines.join('\n')
    if (text === told) return
    told = text
    tell(text)
    aim()
  }

  function letGo(id) {
    const track = aimed.get(id)
    if (track === undefined) main().releaseDevice(id)
    else hands.get(track)?.releaseDevice(id)
  }

  // Ends the players that nobody uses any more.
  function clear() {
    for (const [track, hand] of hands) {
      if ([...aimed.values()].includes(track)) continue
      hands.delete(track)
      hand.close()
    }
  }

  // What somebody holds on the track they had before ends.
  function aim() {
    const words = tracks()
    if (words.length !== 2 * order.length) return
    const next = new Map(order.map((id, i) => [id, words[2 * i] === SELECTED ? undefined : words[2 * i]]))
    for (const id of new Set([...aimed.keys(), ...next.keys()])) {
      if (aimed.get(id) === next.get(id)) continue
      letGo(id)
      if (next.get(id) === undefined) aimed.delete(id)
      else aimed.set(id, next.get(id))
    }
    order.forEach((id, i) => {
      const track = aimed.get(id)
      if (!track) return
      if (!hands.has(track)) hands.set(track, make(track))
      hands.get(track).setTrack(track, !!words[2 * i + 1])
    })
    clear()
  }

  return {
    /** The MIDI inputs that are connected, as `{ id, name }`. */
    devices(list) {
      for (const [id, { kind }] of here) if (kind === 0 && !list.some((device) => device.id === id)) here.delete(id)
      for (const { id, name } of list) here.set(id, { kind: 0, unit: id, name: nameOf(id, plain(name)) })
      send()
    },

    /** The game controller at place `index` of the browser is the first (0) or second (1) from now on, or none is for `null`. */
    pad(player, index, kind = '') {
      const id = PADS[player]
      if (index === null) {
        letGo(id)
        here.delete(id)
      } else {
        const unit = `pad ${index}`
        here.set(id, { kind: player + 1, unit, name: nameOf(unit, padName(kind)) })
      }
      send()
    },

    /** Reads from the app which track each plays. */
    aim() {
      if (toldSong !== song()) send()
      aim()
    },

    /** Tells the app again, which has opened another song or this one anew. */
    again() {
      told = null
      send()
    },

    /** Whether a device has a track of its own, which then plays its message. The others are for the selected track. */
    hear(id, { data, receivedTime, timeStamp }) {
      const track = aimed.get(id)
      if (track === undefined) return false
      hands.get(track)?.hear(id, data, receivedTime || timeStamp)
      return true
    },

    /** The same for a game controller, whose messages go to the selected track otherwise. */
    play(player, data, timeStamp) {
      if (!this.hear(PADS[player], { data, timeStamp })) main().hear(PADS[player], data, timeStamp)
    },

    /** Lets go of all that a device holds, for example because it was unplugged. */
    release: letGo,

    /** The app has given somebody another track. It is remembered by the name of the device. */
    keep() {
      const all = kept()
      const lines = ties().split('\n')
      order.forEach((id, i) => {
        const { name: device } = here.get(id)
        const [track, name] = (lines[i] ?? '').split('\t')
        const at = all.findIndex((one) => one.device === device)
        // One that was chosen in another song stays as it is.
        if (at >= 0 && name === all[at].name && !Number(track)) return
        if (at >= 0) all.splice(at, 1)
        if (name) all.push({ device, song: song(), track: Number(track), name })
      })
      settings.set(KEY, all.length ? all.slice(-MOST) : undefined)
    },

    /** Runs `what` with each `createLivePlay` but that for the selected track, and its track. */
    each(what) {
      for (const [track, hand] of hands) what(hand, track)
    },
  }
}

/**
 * Keeps two players on one track from ending each other's notes. `turn(who, track, pitch, on)` says whether a key that goes down or up is to be
 * played: one that goes up is not while somebody else holds it. `ends(who, track, pitch)` asks the same after that.
 */
export function createSharedKeys() {
  const held = new Map()
  const ends = (who, track, pitch) => ![...(held.get(`${track}:${pitch}`) ?? [])].some((other) => other !== who)
  return {
    ends,
    turn(who, track, pitch, on) {
      const key = `${track}:${pitch}`
      if (on) held.set(key, (held.get(key) ?? new Set()).add(who))
      else if (held.get(key)?.delete(who) && !held.get(key).size) held.delete(key)
      return on || ends(who, track, pitch)
    },
  }
}
