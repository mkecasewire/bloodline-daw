import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { SIZES, THEMES, createAppearance } from './appearance.js'
import { openSettings } from './settings.js'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

function computer({ dark = false, contrast = false, reduced = false } = {}) {
  const queries = { dark: { matches: dark }, contrast: { matches: contrast }, reduced: { matches: reduced } }
  for (const query of Object.values(queries)) {
    query.addEventListener = (_, listener) => { query.tell = (matches) => { query.matches = matches; listener() } }
  }
  return { ...queries, media: (text) => (text.includes('motion') ? queries.reduced : text.includes('contrast') ? queries.contrast : queries.dark) }
}

function page(disk, queries = computer()) {
  const style = new Map()
  const root = { dataset: {}, style: { setProperty: (k, v) => style.set(k, v), removeProperty: (k) => style.delete(k) } }
  let told = 0
  const appearance = createAppearance({ settings: openSettings(() => disk), root, media: queries.media, onChange: () => told++ })
  return { root, style, appearance, told: () => told }
}

const disk = () => ({ text: null, getItem() { return this.text }, setItem(_, value) { this.text = value } })

test('the look stays light until the user chooses, whatever the computer uses', () => {
  const { root, style, appearance } = page(disk(), computer({ dark: true }))
  assert.equal(root.dataset.theme, 'light')
  assert.equal(style.size, 0)
  assert.deepEqual(appearance.now(), [0, 0, 100])
})

test('the chosen theme and size are there again after a reload', () => {
  const store = disk()
  const first = page(store)
  first.appearance.useTheme(1)
  first.appearance.useSize(150)
  assert.equal(first.told(), 2)
  const { root, style, appearance } = page(store)
  assert.equal(root.dataset.theme, 'dark')
  assert.equal(style.get('--size'), 1.5)
  assert.deepEqual(appearance.now(), [1, 1, 150])
  appearance.useSize(100)
  assert.equal(style.size, 0)
})

test('the computer\'s theme is followed while it changes, once that is chosen', () => {
  const queries = computer({ dark: true })
  const { root, appearance, told } = page(disk(), queries)
  appearance.useTheme(3)
  assert.equal(root.dataset.theme, 'dark')
  queries.dark.tell(false)
  assert.equal(root.dataset.theme, 'light')
  queries.contrast.tell(true)
  assert.deepEqual(appearance.now(), [3, 2, 100])
  assert.equal(told(), 3)
})

test('less motion follows the computer live until overridden, including after reload', () => {
  const queries = computer({ reduced: true })
  const store = disk()
  const { root, appearance } = page(store, queries)
  assert.deepEqual(appearance.motion(), [0, true])
  assert.equal(root.dataset.motion, 'less')
  assert.match(read('style.css'), /:root\[data-motion="less"\] :is\(#loading-wheel, #hold \.wheel\) \{ animation: none/)
  queries.reduced.tell(false)
  assert.equal(root.dataset.motion, 'full')
  appearance.useMotion(1)
  assert.deepEqual(page(store).appearance.motion(), [1, true])
  appearance.useMotion(2)
  queries.reduced.tell(true)
  assert.deepEqual(appearance.motion(), [2, false])
  appearance.useMotion(0)
  assert.deepEqual(appearance.motion(), [0, true])
})

test('damaged settings fall back to the standard look', () => {
  const store = disk()
  store.text = '{"theme":"pink","size":9000}'
  assert.deepEqual(page(store).appearance.now(), [0, 0, 100])
})

test('custom themes persist in the browser, clear cleanly, and yield to system high contrast', () => {
  const store = disk()
  const queries = computer({ contrast: false })
  const first = page(store, queries)
  first.appearance.useTheme(4)
  assert.equal(first.appearance.ownTheme(), 'warm-dark')
  assert.equal(first.root.dataset.ownTheme, 'warm-dark')
  const second = page(store, queries)
  assert.equal(second.appearance.ownTheme(), 'warm-dark')
  queries.contrast.tell(true)
  assert.equal(second.appearance.ownTheme(), '')
  assert.equal(second.appearance.now()[1], 2)
  assert.equal(second.root.dataset.theme, 'contrast')
  queries.contrast.tell(false)
  assert.equal(second.appearance.ownTheme(), 'warm-dark')
  second.appearance.useTheme(0)
  assert.equal(second.appearance.ownTheme(), '')
  assert.equal(second.root.dataset.ownTheme, undefined)
})

test('custom colours replace manual high contrast and use their own base on the page', () => {
  const { root, appearance } = page(disk())
  appearance.useTheme(2)
  for (const [i, base] of ['dark', 'light', 'dark', 'contrast'].entries()) {
    appearance.useTheme(4 + i)
    assert.equal(root.dataset.theme, base)
    assert.equal(appearance.now()[1], THEMES.indexOf(base))
  }
  const shared = 'bloodline-theme-1:light:dddddd:-5:224466:888888:45'
  assert.equal(appearance.setOwnTheme(shared), true)
  assert.equal(root.dataset.theme, 'light')
  assert.equal(appearance.setOwnTheme(shared + '0'), false)
  assert.equal(appearance.ownTheme(), shared)
})

// The tables of app/theme.blood and app/themes.blood.
const light = Object.fromEntries([...read('../app/theme.blood').matchAll(/^pub const (\w+): u32 = 0x(\w{6})$/gm)].map(([, name, hex]) => [name, hex.toLowerCase()]))
function table(name) {
  const [, rows] = read('../app/themes.blood').match(new RegExp(`pub const ${name}: [^=]+= \\[([^\\]]+)\\]`))
  const value = (text) => (text.startsWith('0x') ? text.slice(2).toLowerCase() : light[text])
  return Object.fromEntries([...rows.matchAll(/\(([A-Z_]+), (\w+), (\w+)\)/g)].map(([, key, dark, contrast]) => [key, [light[key], value(dark), value(contrast)]]))
}

test('the page has the same colours as the app in every theme', () => {
  const shades = table('SHADES')
  const inks = { ...shades, ...table('INKS') }
  // The player and the page to listen to are pages of their own.
  for (const file of ['style.css', '../player/style.css', 'listening-page.js']) {
    const blocks = [...read(file).matchAll(/:root[^{}]*\{\s*color-scheme:([^}]+)\}/g)]
    assert.equal(blocks.length, 3, file)
    const names = blocks.map(([, block], theme) => {
      const own = [...block.matchAll(/--([\w-]+): ?#(\w{6})/g)]
      for (const [, name, hex] of own) {
        const key = name.replace(/-ink$/, '').replaceAll('-', '_').toUpperCase()
        assert.equal(hex, (name.endsWith('-ink') ? inks : shades)[key]?.[theme], `--${name} in ${THEMES[theme]}, ${file}`)
      }
      return own.map(([, name]) => name).join()
    })
    assert(names[0].length > 90 && names[0] === names[1] && names[0] === names[2], file)
  }
})

test('every colour of the interface comes from the theme', () => {
  const app = new URL('../app/', import.meta.url)
  for (const name of readdirSync(app)) {
    // The faces of the instruments look the same in every theme.
    if (!name.endsWith('.blood') || /^themes?\.blood$|_tests\.blood$|^face_/.test(name)) continue
    const stray = readFileSync(new URL(name, app), 'utf8').match(/0x[\da-f]{6}\b|Color\.(srgb|from_rgb)\(/i)
    assert.equal(stray, null, `app/${name} has a colour of its own: ${stray}. Put it in app/theme.blood and app/themes.blood.`)
    // These two are dark enough for white text, so a thin bar or a border in them is lost on black.
    const thin = readFileSync(new URL(name, app), 'utf8').match(/(?:block\(.*, [1-8]\.0, |border: \.Some\(|border_color: )rgb\((ON|RED)\)/)
    assert.equal(thin, null, `app/${name} has a thin bar or a border in ${thin?.[1]}. Use LINK or SIGNAL.`)
    const rail = readFileSync(new URL(name, app), 'utf8').match(/, (\d+\.0), rgb\((RULE|SOFT_RULE|BUTTON_EDGE)\)\)\n *(if [^\n]*)?block\([^\n]*, \1, rgb\(LINK\)\)/)
    assert.equal(rail, null, `app/${name} has a bar on a rail in ${rail?.[2]}, which is too light in high contrast. Use BUTTON.`)
  }
  // Every colour with a name has a row, so none is left to the rule for unknown ones.
  const rows = table('SHADES')
  for (const name of Object.keys(light)) assert(name in rows, `${name} has no row in app/themes.blood`)
  assert.equal(new Set(Object.values(light)).size, Object.keys(light).length, 'two colours have the same light value')

  const css = read('style.css')
  const plain = [css.slice(css.indexOf(':root { font')), read('help.css')]
  plain.push(...read('blood-ui/host.js').match(/const HOST_STYLE_CSS = `([^`]+)`/)[1].split('\n'))
  for (const file of ['../player/style.css', '../player/player.js', 'listening-page.js']) {
    // Three tables, and the shade behind a dialog.
    const rest = read(file).replace(/:root[^{}]*\{\s*color-scheme:[^}]+\}/g, '').replace('#16161640', '')
    assert.equal(rest.match(/#[\da-f]{6}\b|[: ]white\b/i)?.[0], undefined, file)
  }
  const defined = new Set([...css.matchAll(/--([\w-]+): #/g)].map(([, name]) => name))
  for (const text of plain) {
    assert.equal(text.match(/#[\da-f]{3,8}\b(?=[;, )])/i)?.[0], undefined, text)
  }
  for (const file of ['style.css', 'help.css', 'tuner-panel.js', 'steps.js', 'problems.js', 'blood-ui/host.js']) {
    for (const [, name] of read(file).matchAll(/var\(--([\w-]+)/g)) {
      assert(defined.has(name) || ['size', 'guide-width', 'accent', 'level'].includes(name), `${file} uses --${name}, which no theme has`)
    }
  }
})

// The contrast of WCAG 2.2, 1 to 21.
const contrast = (a, b) => {
  const [x, y] = [a, b].map((hex) => times([[0.2126, 0.7152, 0.0722]], linear(hex))[0] + 0.05)
  return Math.max(x, y) / Math.min(x, y)
}

test('bars and marks of the pages stand out in every theme', () => {
  const shades = table('SHADES')
  const inks = { ...shades, ...table('INKS') }
  THEMES.slice(0, 3).forEach((theme, i) => {
    const check = (ink, ground, need) => assert(contrast(ink, ground) >= need, `${ink} on ${ground} in ${theme}: ${contrast(ink, ground).toFixed(2)}`)
    for (const ground of ['FIELD', 'WHITE', 'ROW_PICKED', 'BUTTON']) check(inks.ON[i], shades[ground][i], 3)
    for (const wave of ['LINK', 'SIGNAL', 'OFF_TEXT', 'OUTLINE']) check(shades[wave][i], shades.FIELD[i], 3)
    // White text on the buttons that matter.
    for (const button of ['ON', 'RED']) check(inks.WHITE[i], shades[button][i], theme === 'contrast' ? 7 : 4.5)
    // The level of a drum step, on the paler rest of its button.
    const mix = [0, 2, 4].map((at) => Math.round(0.4 * parseInt(inks.ON[i].slice(at, at + 2), 16) + 0.6 * parseInt(shades.FIELD[i].slice(at, at + 2), 16)))
    check(inks.ON[i], mix.map((x) => x.toString(16).padStart(2, '0')).join(''), 3)
  })
})

// Machado, Oliveira and Fernandes 2009, full strength, on linear light.
const BLINDNESS = {
  none: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
}
const linear = (hex) => [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
const times = (matrix, v) => matrix.map((row) => row.reduce((sum, x, i) => sum + x * v[i], 0))
function oklab(rgb) {
  const [l, m, s] = times([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]], rgb).map(Math.cbrt)
  return times([[0.2104542553, 0.793617785, -0.0040720468], [1.9779984951, -2.428592205, 0.4505937099], [0.0259040371, 0.7827717662, -0.808675766]], [l, m, s])
}

test('all pairs of track colours stay apart with common colour blindness', (t) => {
  const palettes = [['theme.blood', 'TRACK_COLOURS'], ['themes.blood', 'DARK_TRACKS'], ['themes.blood', 'CONTRAST_TRACKS'],
    ['theme.blood', 'APART_LIGHT'], ['themes.blood', 'APART_DARK'], ['themes.blood', 'APART_CONTRAST']]
  palettes.forEach(([file, name], place) => {
    const second = place > 2
    const colours = read('../app/' + file).match(new RegExp(`${name}: [^=]+= \\[([^\\]]+)\\]`))[1].match(/0x\w{6}/g).map((x) => x.slice(2))
    assert.equal(colours.length, 12)
    for (const [kind, matrix] of Object.entries(BLINDNESS)) {
      const seen = colours.map((hex) => oklab(times(matrix, linear(hex)).map((x) => Math.min(1, Math.max(0, x)))))
      // Distance in OKLab, times 100. About 2 is the smallest difference people see.
      const apart = (a, b) => 100 * Math.hypot(...seen[a].map((x, i) => x - seen[b][i]))
      const pairs = []
      for (let i = 0; i < 12; i++) {
        for (let j = i + 1; j < 12; j++) pairs.push([apart(i, j), i, j])
      }
      const [closest, i, j] = pairs.sort((a, b) => a[0] - b[0])[0]
      const detail = `${name}, ${kind}: closest track colours ${i} and ${j} are ${closest.toFixed(2)} apart`
      assert(closest >= (second ? 6 : 4), detail)
      // In the second set one colour is also clearly lighter than the next, so that it takes no hue at all.
      if (second) seen.forEach(([light], at) => assert(100 * Math.abs(light - seen[(at + 1) % 12][0]) >= 9, `${name}, ${kind}: ${at} and the next are alike in brightness`))
      t.diagnostic(detail)
    }
  })
})

// Two states of one thing. Those that come out closer than 10 in some theme have a shape, letter or line as well, as all others here
// should: the tests in app/themes_tests.blood look at those. OKLab times 100, where about 2 is the smallest difference people see.
// For muted hits the stronger signal is the line through the hit (TEXT on OFF_TEXT). The two fills alone
// can be closer, especially in high contrast.
const STATES = [
  ['RED', 'BUTTON', 5], ['MUTE', 'BUTTON', 10], ['ON', 'BUTTON', 10], // R, M and S, on and off
  ['METER_PEAK', 'METER', 10], ['METER_PEAK', 'METER_LEVEL', 10], ['METER_LEVEL', 'METER', 10], // the line at 0 dB and the level
  ['SIGNAL', 'METER_PEAK', 10], ['ON_LINK', 'LINK', 10], ['ON_LINK', 'SIGNAL', 10], ['LINK', 'FILL', 7], // a peak; the marks in a slider
  ['LINK', 'OFF_TEXT', 5], ['TEXT', 'OFF_TEXT', 10], ['SIGNAL', 'LINK', 10], ['METER_OTHER', 'METER_PEAK', 10], // a muted hit; cuts; two sounds in one picture
]

test('states that belong together stay apart with each kind of colour blindness', () => {
  const rows = table('SHADES')
  for (const [a, b, least] of STATES) {
    for (const [theme] of THEMES.slice(0, 3).entries()) {
      for (const [kind, matrix] of Object.entries(BLINDNESS)) {
        const [x, y] = [a, b].map((name) => oklab(times(matrix, linear(rows[name][theme])).map((v) => Math.min(1, Math.max(0, v)))))
        const apart = 100 * Math.hypot(...x.map((v, i) => v - y[i]))
        assert(apart >= least, `${a} and ${b}, ${THEMES[theme]}, ${kind}: ${apart.toFixed(1)}`)
      }
    }
  }
})

test('the second track colours are kept, and other choices leave them', () => {
  const store = disk()
  const { appearance, told } = page(store)
  assert.equal(appearance.trackColours(), 0)
  appearance.useTrackColours(1)
  appearance.useTheme(1)
  assert.equal(told(), 2)
  assert.equal(page(store).appearance.trackColours(), 1)
})

test('the sizes are those the preferences offer', () => {
  const [, sizes] = read('../app/preference_parts.blood').match(/SIZES: [^=]+= \[([^\]]+)\]/)
  assert.deepEqual(sizes.split(',').map(Number), SIZES)
})
