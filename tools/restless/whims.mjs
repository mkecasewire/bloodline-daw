// Chooses what the robot does next. It prefers what the screen offers, above all what has just appeared.
import { readdirSync, readFileSync } from 'node:fs'
import { ALT, CTRL, SHIFT, SIZE } from './hands.mjs'

// Names are read where they are written, so that new ones take part at once.
const source = (file) => readFileSync(new URL('../../' + file, import.meta.url), 'utf8')
const names = (file, pattern, prefix = '') => [...source(file).matchAll(pattern)].map(([, name]) => prefix + name)
const COMMANDS = [
  ...['commands', 'line_keys', 'first_steps'].flatMap((file) => names(`app/${file}.blood`, /Command \{ name: "([^"$]+)"/g)),
  ...names('app/line_keys.blood', /(?:point|bend_key)\("([^"]+)"/g, 'Point: '),
  ...names('app/lane_range.blood', /on_range\("([^"]+)"/g, 'Automation: '),
  ...names('app/first_steps.blood', /^ +\"(?:beat|sound|melody|mix)\" => \"([^"]+)\"/gm, 'First steps: '),
  ...names('app/lane_range.blood', /\("([^"]+)", \.(?:RampUp|RampDown|Sine|Triangle|Steps)\)/g, 'Automation shape: '),
  ...['Bars', 'Time', 'Both'].map((name) => 'Ruler: ' + name),
  ...['Adaptive', 'Bar', '1/2', '1/4', '1/8', '1/16', 'Off'].map((name) => 'Grid: ' + name),
  ...['3/4', '4/4', '7/8', '12/8'].map((name) => 'Time signature: ' + name),
]
// Songs that use what a robot seldom makes by itself: macros, cells with rules, tunings, layers, bent notes.
const OLD_SONGS = readdirSync(new URL('../old_songs', import.meta.url)).filter((name) => name.endsWith('.bloodline')).map((name) => 'tools/old_songs/' + name)

// Follow the same three lists as track_commands. Guessing the prefix used to ask for
// instruments as effects and never tried a note effect with the right command.
const catalog = source('catalog/catalog.blood')
const labels = new Map([...catalog.matchAll(/^ +(\w+) => \.Some\("([^"]+)"\)/gm)].map(([, kind, label]) => [kind, label]))
function devices(text, list, prefix) {
  const row = text.match(new RegExp(`const ${list}: [^=]+ = \\[([^\\]]+)\\]`))
  if (!row) throw Error('No catalog list for ' + list)
  return row[1].match(/\w+/g).map((kind) => {
    if (!labels.has(kind)) throw Error('No device name for ' + kind)
    return prefix + labels.get(kind)
  })
}
const DEVICES = [
  ...devices(catalog, 'EFFECTS', 'Add effect: '),
  ...devices(catalog, 'INSTRUMENTS', 'Use instrument: '),
  ...devices(source('catalog/note_effects.blood'), 'NOTE_EFFECTS', 'Add effect on notes: '),
  ...names('catalog/kits.blood', /Kit \{ name: "([^"]+)"/g, 'Use drum kit: '),
]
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

const find = (name) => ({ do: 'find', name })
const click = (on) => ({ do: 'click', on })
// Pairing needs any six digits. A page that is paired finds the companion again after a reload.
const PAIR = [
  { do: 'companion', act: 'on' }, find('Preferences: Plugins'), { do: 'wait', ms: 400 }, click('Show a code'), { do: 'wait', ms: 300 },
  click('Code'), { do: 'type', text: '123456' }, { do: 'wait', ms: 400 }, { do: 'key', key: 'Escape' },
]
const PLUGIN_TONE = [find('Add instrument track'), click('Synth'), click('VST3 instrument…'), { do: 'wait', ms: 300 }, click('Made-up Tone v1.0, Robot, Instrument|Synth'), { do: 'wait', ms: 500 }]
const PLUGIN_GAIN = [find('Add effect: VST3 plugin…'), { do: 'wait', ms: 300 }, click('Made-up Gain v1.0, Robot, Fx|Dynamics'), { do: 'wait', ms: 500 }]
// A click on the first cell chooses the place that the launcher's commands are about.
const CELL = [find('Clip launcher or arrangement'), find('Launcher: Add row'), { do: 'click', x: 440, y: 130 }, find('Launcher: New notes in the cell')]
const LAYER = [find('Add instrument track'), find('New note clip'), find('Add a layer')]

export class Whims {
  constructor(random) {
    this.random = random
    this.uses = new Map()
    this.seen = new Set()
    // How many more steps stay with what has just been opened.
    this.stay = 0
  }

  /** What a run begins with: an empty song, the demo song, a kept song, a template, an Ableton set, or some tracks. */
  opening() {
    const { random: r } = this
    if (r.chance(0.5)) return this.whole()
    const demo = [{ do: 'find', name: 'Load the demo song' }, { do: 'wait', ms: 20000, tracks: 4 }]
    return r.pick([
      [],
      [{ do: 'find', name: 'Drum steps' }],
      [{ do: 'find', name: 'Add instrument track' }, this.device(), { do: 'find', name: 'Clip launcher or arrangement' }],
      [{ do: 'drop', file: 'notes.mid', x: 260, y: 140 }, { do: 'find', name: 'Check the notes…' }],
      demo,
      [...demo, { do: 'find', name: 'Add instrument track' }, { do: 'drop', file: 'notes.mid', x: 700, y: 400 }, this.device(), this.device()],
      [...demo, { do: 'click', on: 'Drums' }, this.device(), { do: 'click', on: 'Bass' }, this.device(), { do: 'find', name: 'Group track' }, { do: 'find', name: 'Add return' }],
      [{ do: 'drop', file: 'tone.wav', x: 500, y: 200 }, { do: 'drop', file: 'notes.mid', x: 700, y: 200 }],
      [{ do: 'find', name: 'Add instrument track' }, { do: 'click', x: 260, y: 140, count: 2 }],
      [...PAIR, ...PLUGIN_TONE, find('New note clip'), ...PLUGIN_GAIN],
      [...PAIR, { do: 'drop', file: 'tone.wav', x: 500, y: 200 }, ...PLUGIN_GAIN],
      [find('Add instrument track'), ...CELL],
      LAYER,
    ])
  }

  /** Several steps that belong together, which a robot would hardly find one by one. */
  routine() {
    const { random: r } = this
    const lane = { on: 'Next control', x: r.below(100) / 100, y: 2 + r.below(28) / 10 }
    return r.pick([
      () => [find('Launcher: Cell automation…'), click(r.pick(['Next control', 'Previous control', 'Automation length'])), { do: 'drag', ...lane, dx: r.below(300) - 150, dy: r.below(60) - 30 }, { do: 'click', ...lane, count: 2 }],
      () => [...CELL, find(r.pick(['Launcher: Launch the cell', 'Launcher: Copy to the song', 'Launcher: What follows the cell…']))],
      () => [...LAYER, this.device()],
      () => [{ do: 'variant', name: r.below(1000) + r.pick([' Slower', ' ä 🎹', 'x'.repeat(100)]) }],
      () => [...PAIR, ...(r.chance(0.5) ? PLUGIN_TONE : PLUGIN_GAIN)],
      () => [{ do: 'companion', act: 'turn', value: r.below(101) / 100 }, ...(r.chance(0.5) ? [{ do: 'wait', ms: 700 }] : [])],
      () => [{ do: 'companion', act: r.pick(['crash', 'off', 'on']) }],
    ])()
  }

  /** A song that is there already. */
  whole() {
    const { random: r } = this
    const there = { do: 'wait', ms: 8000, tracks: 1 }
    return r.pick([
      () => [{ do: 'drop', file: r.pick(OLD_SONGS), x: 500, y: 300 }, there],
      () => [{ do: 'find', name: 'New from template…' }, { do: 'click', on: r.pick(['Beat', 'Song', 'Voice', 'Loops']) + ' template' }, there],
      () => [{ do: 'drop', file: 'Harbour Project', x: 500, y: 300 }, { do: 'wait', ms: 3000 }, { do: 'click', on: 'Import' }, { do: 'wait', ms: 20000, tracks: 4 }],
    ].flatMap((make, i) => Array(i ? 1 : 3).fill(make)))()
  }

  device() {
    return { do: 'find', name: this.random.pick(DEVICES) }
  }

  command() {
    const name = this.random.pick(COMMANDS)
    return ENDINGS.includes(name) && this.random.chance(0.8) ? this.device() : { do: 'find', name }
  }

  /** Stays a while with a command that opens something. */
  panel(step) {
    if (step.name.endsWith('…')) this.stay = 4
    return step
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
      // Notes use tempo 60 and beat-locked audio uses its source tempo. For free audio
      // on a changing tempo, aim near the start using the local pace.
      const bpm = song.project.bpm
      const pace = clip.tempo || (Array.isArray(bpm) ? bpm.findLast((point) => point.beat <= clip.start)?.bpm ?? bpm[0].bpm : bpm)
      const x = lanes.x + (clip.start + (clip.dur * pace / 60) * along - view[1]) * view[0]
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
    const { name, field, select } = controls[at]
    this.uses.set(name, (this.uses.get(name) ?? 0) + 1)
    // Without a name, only the place tells which one it was.
    if (!name) return { x: Math.round(controls[at].x + controls[at].w / 2), y: Math.round(controls[at].y + controls[at].h / 2), field, select }
    const nth = controls.slice(0, at).filter((control) => control.name === name).length
    return { on: name, field, select, ...(nth && { nth }) }
  }

  mods() {
    return this.random.chance(0.75) ? 0 : this.random.pick([CTRL, SHIFT, ALT, CTRL | ALT, CTRL | SHIFT, ALT | SHIFT])
  }

  /** The next steps, given what is on the screen: mostly one, or a click and what it leads to. */
  next(screen) {
    const { random: r } = this
    const { controls } = screen
    // A new panel is worth some more steps than the first that comes to mind.
    const kind = this.stay > 0 ? r.below(52) : r.below(100)
    this.stay--
    if (controls.length && kind < 46) {
      const { field, select, ...where } = this.control(controls)
      const click = { do: 'click', ...where }
      if (select) return [click, { do: 'key', key: r.pick(['ArrowUp', 'ArrowDown', 'Home', 'End']) }, { do: 'key', key: 'Enter' }]
      if (field && r.chance(0.7)) return [click, { do: 'type', text: r.pick(TEXTS) }]
      if (r.chance(0.08)) click.button = 'right'
      else if (r.chance(0.08)) click.count = 2
      return [click]
    }
    if (controls.length && kind < 52) {
      const { field, select, ...where } = this.control(controls)
      if (select) return [{ do: 'click', ...where }, { do: 'key', key: 'Escape' }]
      return [{ do: 'drag', ...where, dx: r.below(400) - 200, dy: r.below(200) - 100, ...(r.chance(0.3) && { mods: this.mods() }) }]
    }
    if (kind < 57) return [{ do: 'click', ...this.spot(screen), mods: this.mods(), count: r.pick([1, 1, 2]) }]
    // Many commands need something selected.
    if (kind < 62) return [{ do: 'key', key: 'Escape' }, { do: 'click', ...this.spot(screen) }, this.panel(this.command())]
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
    if (kind < 92) return [this.panel(this.command())]
    if (kind < 93) return this.routine()
    if (kind < 94) return [this.device()]
    if (kind < 95) return [{ do: 'wheel', ...this.spot(screen), dx: r.below(400) - 200, dy: r.below(800) - 400, mods: this.mods() }]
    if (kind < 96) return [{ do: 'size', ...r.pick(SIZES) }]
    if (kind < 97) return [{ do: 'wait', ms: 200 + r.below(1500) }]
    if (kind < 98) return [{ do: 'drop', file: r.pick(['tone.wav', 'tone.wav', 'notes.mid', 'damaged.bloodline']), ...this.spot(screen) }]
    if (kind < 99) return [{ do: 'copy', sound: r.chance(0.5) }]
    return r.chance(0.5) ? [{ do: 'reload', soon: r.chance(0.5) }] : []
  }
}
