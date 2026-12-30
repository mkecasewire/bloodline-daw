// Chooses what the robot does next. It prefers what the screen offers, above all what has just appeared.
import { readFileSync } from 'node:fs'
import { ALT, CTRL, SHIFT, SIZE } from './hands.mjs'

// Names are read where they are written, so that new ones take part at once.
const read = (file, pattern) => [...readFileSync(new URL('../../' + file, import.meta.url), 'utf8').matchAll(pattern)].map(([, name]) => name)
const COMMANDS = read('app/commands.blood', /Command \{ name: "([^"$]+)"/g)
const DEVICES = read('catalog/catalog.blood', /^ +[A-Z_]+ => \.Some\("([^"]+)"\)/gm)
// These end what came before, so they come seldom.
const ENDINGS = ['New project', 'Load the demo song']

const KEYS = [
  [' '], [' ', SHIFT], ['Home'], ['z', CTRL], ['z', CTRL], ['z', CTRL], ['z', CTRL | SHIFT], ['z', CTRL | SHIFT], ['l', CTRL], ['t', ALT], ['t', ALT | SHIFT], ['e', CTRL], ['e', CTRL],
  ['d', CTRL], ['d', CTRL], ['c', CTRL], ['x', CTRL], ['v', CTRL], ['v', CTRL], ['a', CTRL], ['j', CTRL], ['ArrowLeft'], ['ArrowRight'], ['ArrowRight', SHIFT],
  ['ArrowUp'], ['ArrowDown'], ['Enter'], ['F2'], ['F10', SHIFT], ['Delete'], ['Delete'], ['Escape'], ['w'], ['m'], ['g'], ['m', SHIFT], ['r'], ['s'], ['Tab'],
  ['PageUp'], ['PageDown'], ['PageDown', SHIFT], ['+'], ['-'],
]
const TEXTS = ['', '0', '1', '-1', '7', '64', '120', '0.5', '99999999', '-99999999', '1e9', 'NaN', '3/4', 'C#', 'Bass', 'ä 🎹 <b>', 'x'.repeat(300)]
const SIZES = [SIZE, SIZE, { w: 1280, h: 720 }, { w: 1920, h: 1080 }, { w: 900, h: 600 }, { w: 500, h: 400 }]

export class Whims {
  constructor(random) {
    this.random = random
    this.uses = new Map()
    this.seen = new Set()
  }

  /** What a run begins with: an empty song, the demo song, or some tracks. */
  opening() {
    const { random: r } = this
    const demo = [{ do: 'find', name: 'Load the demo song' }, { do: 'wait', ms: 20000, tracks: 4 }]
    return r.pick([
      [],
      demo,
      [...demo, { do: 'find', name: 'Add instrument track' }, { do: 'drop', file: 'notes.mid', x: 700, y: 400 }, this.device(), this.device()],
      [...demo, { do: 'click', on: 'Drums' }, this.device(), { do: 'click', on: 'Bass' }, this.device(), { do: 'find', name: 'Group track' }, { do: 'find', name: 'Add return' }],
      [{ do: 'drop', file: 'tone.wav', x: 500, y: 200 }, { do: 'drop', file: 'notes.mid', x: 700, y: 200 }],
      [{ do: 'find', name: 'Add instrument track' }, { do: 'click', x: 260, y: 140, count: 2 }],
    ])
  }

  device() {
    const name = this.random.pick(DEVICES)
    return { do: 'find', name: `${this.random.chance(0.7) ? 'Add effect' : 'Use instrument'}: ${name}` }
  }

  command() {
    const name = this.random.pick(COMMANDS)
    return ENDINGS.includes(name) && this.random.chance(0.8) ? this.device() : { do: 'find', name }
  }

  /** A place among the tracks, on a clip if there is one. */
  spot({ song, view, size, lanes }) {
    const { random: r } = this
    const clips = song?.project.clips ?? []
    if (clips.length && view.length && r.chance(0.7)) {
      const clip = r.pick(clips)
      const row = song.project.tracks.findIndex((track) => track.id === clip.track)
      // The name strip, an edge or the inside.
      const along = r.pick([0.02, 0.5, 0.98, r.below(100) / 100])
      const x = lanes.x + (clip.start + (clip.dur * song.project.bpm / 60) * along - view[1]) * view[0]
      const y = lanes.y + row * lanes.row - view[2] + r.pick([7, 7, 25, 45, 62])
      if (x > lanes.x && x < size.w - 2 && y > lanes.y && y < size.h - 2) return { x: Math.round(x), y: Math.round(y) }
    }
    return { x: r.below(size.w), y: r.below(size.h) }
  }

  /** A control, more often one that is new on the screen or was seldom used. */
  control(controls) {
    const weights = controls.map(({ name }) => (this.seen.has(name) ? 1 : 6) / (1 + (this.uses.get(name) ?? 0)))
    let left = (this.random.below(1e6) / 1e6) * weights.reduce((sum, weight) => sum + weight, 0)
    const at = Math.max(0, weights.findIndex((weight) => (left -= weight) < 0))
    this.seen = new Set(controls.map(({ name }) => name))
    const { name, field } = controls[at]
    this.uses.set(name, (this.uses.get(name) ?? 0) + 1)
    // Without a name, only the place tells which one it was.
    if (!name) return { x: Math.round(controls[at].x + controls[at].w / 2), y: Math.round(controls[at].y + controls[at].h / 2), field }
    const nth = controls.slice(0, at).filter((control) => control.name === name).length
    return { on: name, field, ...(nth && { nth }) }
  }

  mods() {
    return this.random.chance(0.75) ? 0 : this.random.pick([CTRL, SHIFT, ALT, CTRL | ALT, CTRL | SHIFT, ALT | SHIFT])
  }

  /** The next steps, given what is on the screen: mostly one, or a click and what it leads to. */
  next(screen) {
    const { random: r } = this
    const { controls } = screen
    const kind = r.below(100)
    if (controls.length && kind < 46) {
      const { field, ...where } = this.control(controls)
      const click = { do: 'click', ...where }
      if (field && r.chance(0.7)) return [click, { do: 'type', text: r.pick(TEXTS) }]
      if (r.chance(0.08)) click.button = 'right'
      else if (r.chance(0.08)) click.count = 2
      return [click]
    }
    if (controls.length && kind < 52) {
      const { field, ...where } = this.control(controls)
      return [{ do: 'drag', ...where, dx: r.below(400) - 200, dy: r.below(200) - 100, ...(r.chance(0.3) && { mods: this.mods() }) }]
    }
    if (kind < 57) return [{ do: 'click', ...this.spot(screen), mods: this.mods(), count: r.pick([1, 1, 2]) }]
    // Many commands need something selected.
    if (kind < 62) return [{ do: 'key', key: 'Escape' }, { do: 'click', ...this.spot(screen) }, this.command()]
    if (kind < 65) return [{ do: 'click', ...this.spot(screen), button: 'right' }]
    if (kind < 78) {
      const step = { do: 'drag', ...this.spot(screen), dx: r.pick([-600, -48, -12, 6, 48, 96, 700, r.below(800) - 400]), dy: r.pick([0, 0, 0, 66, -66, 300, r.below(300) - 150]), mods: this.mods() }
      if (r.chance(0.3)) {
        const [key, mods = 0] = r.pick(KEYS)
        step.during = { key, mods }
      }
      return [step]
    }
    if (kind < 89) {
      const [key, mods = 0] = r.pick(KEYS)
      return [{ do: 'key', key, mods }]
    }
    if (kind < 93) return [this.command()]
    if (kind < 94) return [this.device()]
    if (kind < 95) return [{ do: 'wheel', ...this.spot(screen), dx: r.below(400) - 200, dy: r.below(800) - 400, mods: this.mods() }]
    if (kind < 96) return [{ do: 'size', ...r.pick(SIZES) }]
    if (kind < 97) return [{ do: 'wait', ms: 200 + r.below(1500) }]
    if (kind < 98) return [{ do: 'drop', file: r.pick(['tone.wav', 'tone.wav', 'notes.mid', 'damaged.bloodline']), ...this.spot(screen) }]
    if (kind < 99) return [{ do: 'copy' }]
    return r.chance(0.5) ? [{ do: 'reload', soon: r.chance(0.5) }] : []
  }
}
