// Every panel and dialog, and how to open it. A new panel is one line in PANELS.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { textFaults, watchText } from './text.mjs'

/**
 * A line is a name and the steps to it. A step is a command of the search (Ctrl+K), `{ click }` for a control by its name,
 * `audio` or `notes` for selecting a clip of that kind, `{ press }` for a key, or `{ recordings }` with names to drop. Escape closes the panel;
 * `after` has the steps that are needed besides.
 */
const audio = { name: 'Drums', about: 'Clip at' }
const notes = { name: 'Melody', about: 'Clip at' }
const undo = { press: 'z', modifiers: 2 }
const effect = (name, on = '') => ({ name: `effect ${name}`, open: [audio, `Add effect${on}: ${name}`], after: [undo] })
const instrument = (name) => ({ name: `instrument ${name}`, open: [notes, `Use instrument: ${name}`, 'Instrument of the track'] })
const panel = (name, ...open) => ({ name, open })
const toggled = (name, ...open) => ({ name, open, after: [open.at(-1)] })

export const PANELS = [
  panel('arrangement'),
  panel('audio clip', audio, 'Show the selected clip below the tracks'),
  panel('note clip', notes, 'Show the selected clip below the tracks'),
  panel('command search', { press: 'k', modifiers: 2 }),
  toggled('automation', audio, 'Show or hide automation'),
  toggled('mixer', 'Mixer or arrangement'),
  toggled('launcher', 'Clip launcher or arrangement'),
  { name: 'launcher cell', open: ['Clip launcher or arrangement', 'Launcher: Add row', 'Launcher: New notes in the cell', 'Launcher: Start and length of the cell…'], after: ['Clip launcher or arrangement'] },
  { name: 'launcher cell groove', open: ['Clip launcher or arrangement', 'Launcher: Add row', 'Launcher: New notes in the cell', 'Launcher: Groove of the cell…'], after: ['Clip launcher or arrangement'] },
  { name: 'launcher cell colour', open: ['Clip launcher or arrangement', 'Launcher: Add row', 'Launcher: New notes in the cell', 'Launcher: Colour of the cell…'], after: ['Clip launcher or arrangement'] },
  { name: 'launcher controller', open: ['Clip launcher or arrangement', 'Launcher: Assign to a controller…'], after: ['Clip launcher or arrangement'] },
  toggled('loudness', 'Loudness'),
  toggled('ideas', 'Ideas'),
  toggled('notepad', 'Notes'),
  toggled('play an instrument', 'Play an instrument'),
  panel('drum steps', 'Drum steps', { click: 'Stop loop' }),
  panel('check the mix', 'Check the mix'),
  panel('tuner', 'Tuner'),
  panel('metronome', 'Metronome sound and level…'),
  panel('time changes', 'Tempo and time signature changes…'),
  panel('live sets', 'Look through Ableton sets…'),
  panel('earlier versions', 'Earlier versions…'),
  panel('export', 'Export song or tracks as WAV…'),
  panel('undo steps', 'Undo steps…'),
  panel('key of the song', 'Key of the song…'),
  panel('missing plugins', 'Missing plugins…'),
  panel('finish for release', 'Finish for release…'),
  panel('tuning', 'Tuning of the song…'),
  panel('match a song', 'Match a song…'),
  panel('templates', 'New from template…'),
  panel('new instrument', 'New instrument from recordings…'),
  { name: 'zones', open: ['New instrument from recordings…', { recordings: ['Keys C2 soft.wav', 'Keys F#2 soft.wav', 'Keys C3 soft.wav', 'Keys C2 loud.wav', 'Keys F#2 loud.wav', 'Keys C3 loud.wav'] }, { click: 'Loop' }], after: [undo, undo] },
  ...['Audio', 'Appearance', 'Keyboard', 'Files', 'Plugins', 'Controllers', 'Sync'].map((page) => panel('preferences ' + page, 'Preferences: ' + page)),
  panel('guide', 'Guide'),
  panel('what is new', 'What is new'),
  panel('shortcuts', 'Keyboard and mouse shortcuts'),
  { name: 'built-in sounds', open: ['Built-in sounds'], after: ['Project audio'] },
  panel('unused files', 'Remove unused audio files…'),
  panel('repeat', audio, 'Repeat the selection…'),
  panel('cut at hits', audio, 'Cut at hits…'),
  panel('new beat', audio, 'New beat from this loop…'),
  panel('groove', notes, 'Groove…'),
  panel('normalise', audio, 'Edit audio: Normalise…'),
  panel('correct pitch', audio, 'Correct pitch…'),
  panel('clip effect', audio, 'Effect on the clip…'),
  panel('clean up', audio, 'Clean up the clip…'),
  panel('upside down', audio, 'Turn upside down…'),
  panel('split into parts', audio, 'Split into parts…'),
  panel('web effect', audio, 'Web effect…'),
  panel('beats', audio, 'Beats…'),
  panel('turn into notes', audio, 'Turn into notes…'),
  panel('drum pad', audio, 'Put on a drum pad…'),
  panel('tempo and pitch', audio, 'Tempo and pitch…'),
  panel('clip colour', audio, 'Colour of the clips…'),
  panel('send track to', audio, 'Send track to…'),
  panel('track delay', audio, 'Track delay…'),
  panel('note editor', notes, 'Edit notes'),
  panel('change notes', notes, 'Edit notes', 'Change notes…'),
  ...['velocity', 'how often notes play', 'the range of the velocities', 'pitch bend', 'modulation'].map((lane) =>
    ({ name: 'notes ' + lane, open: [notes, 'Edit notes', `Show ${lane} under the notes`], after: ['Show velocity under the notes'] })),
  ...['Synth', 'Sampler', 'Drum machine', 'FM synth', 'Wavetable', 'Organ', 'Electric piano', 'Strings', 'Granular', 'Hardware synth'].map(instrument),
  ...['Equaliser', 'Compressor', 'Delay', 'Reverb', 'Room', 'Limiter', 'Saturator', 'Chorus', 'Flanger', 'Phaser', 'Bitcrusher', 'Gate', 'De-esser',
    'Stereo tool', 'Transient shaper', 'Glitch', 'Dynamic EQ', 'Amp', 'Multiband compressor', 'Duck to the beat', 'Vocoder'].map((name) => effect(name)),
]

/** Commands with a panel that are left out, and why. */
export const LEFT_OUT = {
  'Send tracks as a file…': 'saves a file at once',
  'Import a folder…': 'the file dialog of the browser',
  'Import from Ableton…': 'the file dialog of the browser',
  'Import REAPER project…': 'the file dialog of the browser',
  'Import DAWproject…': 'the file dialog of the browser',
  'What the import changed…': 'needs an imported song',
  'Add tracks from a file…': 'the file dialog of the browser',
  'Add a folder of sounds…': 'the file dialog of the browser',
  'Export the video with the music…': 'needs a video',
  'Export each part of the song…': 'needs named parts, and is the export panel then',
  'Launcher: Details of the cell…': 'the panel of "Start and length of the cell…"',
  'Launcher: What follows the cell…': 'a menu',
  'Launcher: Row: next and tempo…': 'a menu',
  'Key of the built-in loops…': 'a menu',
  'Add effect: VST3 plugin…': 'needs the companion app',
  'Zones of the instrument…': 'the panel that a new instrument opens',
}

export const SIZES = { small: [1280, 720, 100], usual: [1440, 900, 100], large: [1440, 900, 150] }
export const THEMES = ['light', 'dark', 'contrast']

/** Faults that are meant to be, as a pattern of the fault with the reason. */
export const ACCEPTED = [
  [/Cut off: "(Drums|Bass|Chords|Lead|Melody|Loop 8 bars)"$/, 'names in the song end where their clip or part does'],
  [/^(guide|what is new): (Cut off: "Drop audio or MIDI|Hard to read: "Loop 8 bars")/, 'the guide takes a part of the width while it is open'],
  [/^effect Multiband compressor: .*"(Blue bar = used|Remove unused)"/, 'the tall panel covers the end of the list of files in a low window'],
]

// OFF_TEXT of app/theme.blood and app/themes.blood.
const FAINT = { light: [0x6b, 0x6d, 0x6f], dark: [0x8d, 0x90, 0x93], contrast: [0xbf, 0xbf, 0xbf] }

const frame = (page) => page.run('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))')

/** A place to click on the control with this name, and with a description that starts with `about`. */
const spot = (page, name, about, within) => page.run(`(() => {
  const e = [...document.querySelectorAll('${within} :is(button, input)')].find((e) => {
    const r = e.getBoundingClientRect()
    return (e.ariaLabel || e.textContent.trim()) === ${JSON.stringify(name)} && (e.getAttribute('aria-description') ?? '').startsWith(${JSON.stringify(about)}) && r.width && r.height
  })
  if (e?.disabled) throw Error('"' + e.ariaLabel + '" cannot be used: ' + e.getAttribute('aria-description'))
  const r = e?.getBoundingClientRect()
  return r && [r.x + Math.min(r.width / 2, 12), r.y + Math.min(r.height / 2, 8)]
})()`)

async function find(page, name, about = '', within = 'body', wait = 5000) {
  for (const end = Date.now() + wait; Date.now() < end; await delay(30)) {
    const at = await spot(page, name, about, within)
    if (at) return at
  }
  throw Error(`Expected the control "${name}"`)
}

// Drops short tones with these names on the page, as WAV files of one channel with 16 bits.
function dropTones(names) {
  const [rate, frames] = [8000, 12000]
  const data = new DataTransfer()
  names.forEach((name, i) => {
    const words = Int16Array.from({ length: frames }, (_, k) => 9000 * Math.sin((2 * Math.PI * 65.4 * 2 ** ((i % 3) / 2) * k) / rate) * Math.exp(-k / frames))
    const head = new DataView(new ArrayBuffer(44))
    new Uint8Array(head.buffer).set(new TextEncoder().encode('RIFF    WAVEfmt                     data'))
    for (const [at, value] of [[4, 36 + 2 * frames], [16, 16], [24, rate], [28, 2 * rate], [40, 2 * frames]]) head.setUint32(at, value, true)
    for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) head.setUint16(at, value, true)
    data.items.add(new File([head, words], name, { type: 'audio/wav' }))
  })
  dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
}

async function step(page, what) {
  if (what.press) await page.press(what.press, what.modifiers)
  else if (what.type) {
    await page.press('a', 2)
    await page.type(what.type)
  } else if (what.recordings) await page.run(`(${dropTones})(${JSON.stringify(what.recordings)})`)
  else if (what.click) await page.click(...await find(page, what.click))
  else {
    const { name, about } = what.name ? what : { name: what }
    await page.press('k', 2)
    await frame(page)
    await page.type(name)
    await frame(page)
    await page.click(...await find(page, name, about, '#access-overlay'))
  }
  await frame(page)
}

/** Waits until nothing on the page has changed for a moment, for at most four seconds. */
async function settled(page) {
  let before
  for (const end = Date.now() + 4000; Date.now() < end; await delay(120)) {
    const now = await page.run(`[...document.querySelectorAll('button, [role]')].map((e) => e.ariaLabel + e.getAttribute('aria-description')).join() + document.body.innerText`)
    if (now === before) return
    before = now
  }
}

/** Paints the whole page again, with or without its texts: a window that is one pixel wider or narrower does that. */
async function repaint(page, [width, height], hide) {
  await page.run(`watchedText.runs = []; watchedText.hide = ${hide}; document.documentElement.toggleAttribute('data-no-text', ${hide}); void 0`)
  await page.resize(hide ? width : width + 1, height)
  await frame(page)
  await frame(page)
}

const plain = PANELS.filter(({ name }) => !/^(effect|instrument) /.test(name))
/** What a pull request checks: `[theme, size, panels]`. The effects and instruments share their drawing, so light is enough. */
const FEW = [['light', 'small', PANELS], ['light', 'large', PANELS], ['dark', 'small', plain], ['contrast', 'small', plain]]

/** Checks the panels in some or all themes and sizes, a few pages at a time. Fails with a list of the faults. */
export async function checkPanels(open, { folder, readPng, all }) {
  const views = all ? THEMES.flatMap((theme) => Object.keys(SIZES).map((size) => [theme, size, PANELS])) : FEW
  const jobs = views.flatMap(([theme, size, panels]) => {
    const pages = Math.ceil(panels.length / 50)
    return Array.from({ length: pages }, (_, i) => ({ theme, size, folder: join(folder, theme + '-' + size), readPng, only: panels.filter((_, at) => at % pages === i) }))
  })
  const found = new Set()
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let job; (job = jobs.shift());) {
      for (const [name, fault] of await panelFaults(open, job)) found.add(`${job.theme}, ${job.size}: ${name}: ${fault}`)
    }
  }))
  if (found.size) throw Error('Faults in the panels:\n' + [...found].sort().join('\n'))
}

/** Opens every panel in one theme and size. Gives a list of `[panel, fault]`, and saves the pictures in `folder`. */
export async function panelFaults(open, { theme, size, folder, readPng, only = PANELS }) {
  const [width, height, percent] = SIZES[size]
  const page = await open()
  const out = []
  // The song shows behind most panels, so a fault counts where it is seen first.
  const known = new Set()
  try {
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${watchText})()
      localStorage.setItem('bloodline-settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bloodline-settings')), theme: '${theme}', size: ${percent} }))
      addEventListener('DOMContentLoaded', () => document.head.insertAdjacentHTML('beforeend', '<style>[data-no-text] * { color: transparent !important }</style>'))` })
    await page.resize(width, height)
    await page.reload()
    await find(page, 'Load the demo song', '', 'body', 20000)
    await step(page, 'Load the demo song')
    // Six pages make the demo song at once, which takes 11 seconds on a quick computer.
    await find(page, 'Drums menu', '', 'body', 60000)
    for (const what of ['Add return', 'Add instrument track', 'Rename track', { type: 'Melody' }, { press: 'Enter' }, { click: 'Synth' }, { press: 'Escape' }, 'New note clip on the track']) await step(page, what)
    for (const { name, open: steps, after = [] } of only) {
      const from = page.errors.length
      try {
        await page.press('Escape')
        await page.press('Escape')
        // What an earlier panel had to say.
        await page.run("document.querySelector('#notice #error:not([hidden]) ~ #dismiss')?.click()")
        for (const what of steps) await step(page, what)
        await settled(page)
        const look = async () => {
          await repaint(page, [width, height], false)
          const runs = await page.run('watchedText.all()')
          const seen = await page.picture()
          await repaint(page, [width, height], true)
          const faults = textFaults(runs, readPng(await page.picture()), theme === 'contrast' ? 7 : 4.5, FAINT[theme])
          return [faults.filter((fault) => !known.has(fault) && !ACCEPTED.some(([pattern]) => pattern.test(`${name}: ${fault}`))), seen]
        }
        let [faults, seen] = await look()
        // Something that changed in between, such as a waveform that arrived, is no fault.
        if (faults.length) {
          const [again, later] = await look()
          faults = faults.filter((fault) => again.includes(fault))
          seen = later
        }
        if (folder) {
          await mkdir(folder, { recursive: true })
          await writeFile(join(folder, name.replace(/\W+/g, '-') + '.png'), seen)
        }
        for (const fault of faults) {
          known.add(fault)
          out.push([name, fault])
        }
        await page.press('Escape')
        await page.press('Escape')
        for (const what of after) await step(page, what)
      } catch (error) { out.push([name, 'Could not be opened: ' + error.message]) }
      // Port 47813 is the companion app, which is not there.
      for (const error of page.errors.splice(from)) if (!error.includes(':47813')) out.push([name, 'The page reported: ' + error])
    }
  } finally { await page.close() }
  return out
}

/** Puts a fault of each kind on the page and checks that all are found. */
export async function plantedFaults(page, readPng) {
  await page.run(`(${watchText})()`)
  const paint = (hide) => page.run(`(() => {
    document.querySelector('#planted')?.remove()
    const canvas = document.createElement('canvas')
    canvas.id = 'planted'
    canvas.width = innerWidth
    canvas.height = innerHeight
    canvas.style.cssText = 'position:absolute; inset:0; z-index:9'
    document.querySelector('#surface').append(canvas)
    Object.assign(watchedText, { runs: [], hide: ${hide} })
    const ink = canvas.getContext('2d')
    ink.fillStyle = '#eeeeee'
    ink.fillRect(0, 0, innerWidth, innerHeight)
    ink.font = '14px sans-serif'
    const write = (text, x, y, colour = '#111111') => { ink.fillStyle = colour; ink.fillText(text, x, y) }
    write('fine', 20, 40)
    write('pale', 20, 80, '#bbbbbb')
    write('beyond', innerWidth - 20, 120)
    write('one', 20, 160)
    write('two', 30, 163)
    ink.save()
    ink.beginPath()
    ink.rect(20, 180, 30, 20)
    ink.clip()
    write('shortened', 20, 195)
    ink.restore()
    ink.beginPath()
    ink.rect(20, 220, 90, 8)
    ink.clip()
    write('halved', 20, 233)
  })()`)
  await paint(false)
  const runs = (await page.run('watchedText.all()')).filter((r) => !r.page)
  await paint(true)
  await frame(page)
  const faults = textFaults(runs, readPng(await page.picture()), 4.5).join(' | ')
  const expected = 'Cut off above or below: "halved" | Cut off: "shortened" | Hard to read: "pale", 1.7 to 1 | Outside the window: "beyond" | Over each other: "one" and "two"'
  if (faults !== expected) throw Error(`Expected ${expected}. Found: ${faults}`)
}
