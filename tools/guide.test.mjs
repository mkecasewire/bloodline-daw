import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { collectSite, PACKAGES } from './build.mjs'

function site(t) {
  const root = mkdtempSync(join(tmpdir(), 'bloodline-guide-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const guide = join(root, 'docs', 'guide')
  mkdirSync(guide, { recursive: true })
  mkdirSync(join(root, 'web'))
  mkdirSync(join(root, 'dist'))
  writeFileSync(join(root, 'web/index.html'), '<main><!-- guide-pages --></main>')
  writeFileSync(join(root, 'web/sw.js'), '')
  for (const name of PACKAGES) writeFileSync(join(root, 'dist', name + '.wasm'), '')
  function build() {
    collectSite(root)
    const page = readFileSync(join(root, 'dist/index.html'), 'utf8')
    const library = readFileSync(join(root, 'dist/guide.html'), 'utf8')
    const worker = readFileSync(join(root, 'dist/sw.js'), 'utf8')
    const integrity = text => 'sha256-' + createHash('sha256').update(text).digest('base64')
    assert.ok(page.includes(`data-integrity="${integrity(library)}"`))
    for (const text of [page, library]) assert.ok(worker.includes(integrity(text)))
    return page.replace('<template id="guide-link"', () => library + '<template id="guide-link"')
  }
  return { root, guide, build }
}

test('only news is inline, every page and picture is cached, and all local links resolve', (t) => {
  const { root, guide, build } = site(t)
  cpSync(new URL('../docs/guide/', import.meta.url), guide, { recursive: true })
  const html = build()
  const files = readdirSync(guide).filter(name => name.endsWith('.md'))
  const ids = Array.from(html.matchAll(/<article id="([^"]+)" hidden><h1>/g), m => m[1])
  assert.equal(ids[0], 'guide-README')
  assert.deepEqual(ids.slice().sort(), files.map(file => 'guide-' + file.slice(0, -3)).sort())
  const links = Array.from(html.matchAll(/href="#([^"]+)"/g), m => m[1])
  assert.deepEqual(new Set(links), new Set(ids))
  const known = readFileSync(new URL('../app/commands.blood', import.meta.url), 'utf8')
  const commands = Array.from(html.matchAll(/class="command">([^<]+)</g), m => m[1])
  assert.ok(commands.length)
  for (const name of commands) assert.ok(known.includes(`Command { name: "${name}"`), 'no command is called ' + name)
  const news = html.match(/<article id="guide-new".*?<\/article>/s)[0]
  const titles = Array.from(news.matchAll(/<li><strong>([^<]+)\.<\/strong> /g), m => m[1])
  assert.equal(titles.length, news.match(/<li>/g).length, 'an entry does not begin with a bold sentence')
  assert.equal(new Set(titles).size, titles.length)
  for (const image of readdirSync(guide).filter(name => name.endsWith('.png'))) {
    assert.ok(html.includes('src="data:image/png;base64,' + readFileSync(join(guide, image), 'base64') + '"'))
  }
  const page = readFileSync(join(root, 'dist/index.html'), 'utf8')
  assert.deepEqual(Array.from(page.matchAll(/<article id="([^"]+)"/g), m => m[1]), ['guide-new'])
  assert.ok(!page.includes('data:image/png'))
})

// Names with a › that are not in a menu, and why.
const elsewhere = new Map([
  ['Preferences › Files › Space…', 'a button on that page'],
  ['Issues › New issue', 'a page of GitHub'],
  ['Pages › What is new', 'the list of pages in the window of the guide'],
  ['Sounds › My sounds', 'a heading in the list on the left'],
  ['Beats… › Straighten', 'a button in the panel that Beats… opens'],
  ['Songs… › Take from this song…', 'a button in the panel that Songs… opens'],
  ['Time › Place clips… › To the start marker', 'a line of the small menu that Place clips… opens'],
])

// Names that are in a group of one menu, and at first sight in another.
const otherMenus = new Map([
  ['Find similar…', 'the menu of a sound in the list on the left'],
  ['Order of the parts…', 'the menu of the ruler'],
])

/** The ways through the menus in a page of the guide that the app does not have. */
function strangeNames(markdown) {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
  const menus = read('app/grouped_menus.blood')
  const known = new Set(elsewhere.keys())
  const labels = new Map()
  for (const [, group, label, command] of menus.matchAll(/^ +\(\.\w+, "([^"]*)", "([^"]*)", "([^"]*)"\)/gm)) {
    known.add(`${group} › ${label}`).add(`${group} › ${command}`)
    if (labels.get(label) !== '') labels.set(label, group)
  }
  // Some lines change their name, such as Mute and Unmute.
  for (const [, label, rest] of menus.matchAll(/^ +"([^"]+)" => (.*e\.label = .*)$/gm)) {
    for (const [, other] of rest.matchAll(/e\.label = "([^"$]+)"/g)) known.add(`${labels.get(label)} › ${other}`)
  }
  const kinds = new Map(Array.from(read('catalog/catalog.blood').matchAll(/^ +(\w+) => \.Some\("([^"]+)"\)/gm), m => [m[1], m[2]]))
  for (const [, list, group] of menus.matchAll(/^ +(catalog\.[\w. |]+) => "([^"]+)"$/gm)) {
    for (const [, kind] of list.matchAll(/catalog\.(\w+)/g)) known.add(`${group} › ${kinds.get(kind)}`)
  }
  for (const [kind, name] of kinds) if (kind.startsWith('NOTE_')) known.add(`Notes › ${name}`).add(`Single notes › ${name}`)
  for (const [, page] of read('app/commands.blood').matchAll(/Command \{ name: "Preferences: ([^":]+)"/g)) known.add(`Preferences › ${page}`)
  const strange = []
  for (const block of markdown.split(/\r?\n(?:\r?\n|(?=\||- |\d+\. ))/)) {
    const text = block.replace(/\s+/g, ' ')
    const names = Array.from(text.matchAll(/\*\*([^*]+)\*\*(?: › \[([^\]]+)\]\(app\))?/g), ([, bold, link]) => (link ? `${bold} › ${link}` : bold))
    strange.push(...names.filter(name => name.includes(' › ') && !known.has(name)))
    // What is in a group is not in sight when the menu opens.
    for (const [, name] of text.matchAll(/(?:ight-click|menu of)[^.*]*(?:\*\*[^*]+\*\*[^.*]*)?choose \*\*([^*]+)\*\*/g)) {
      if (labels.get(name) && !otherMenus.has(name)) strange.push(name)
    }
  }
  return strange
}

test('every way through the menus that the guide names is in the app', () => {
  assert.deepEqual(strangeNames('Choose **Sound ›\n  Find similar…**, **Sound › Find a pony…** or **Finish and share** › [Songs…](app).'), ['Sound › Find a pony…', 'Finish and share › Songs…'])
  assert.deepEqual(strangeNames('Right-click the cell and choose **Insert stop** or **Edit › Insert stop**.'), ['Insert stop'])
  const guide = new URL('../docs/guide/', import.meta.url)
  const pages = readdirSync(guide).filter(name => name.endsWith('.md')).map(name => [name, readFileSync(new URL(name, guide), 'utf8')])
  for (const [name, text] of pages) assert.deepEqual(strangeNames(text), [], name)
  // The list of exceptions does not grow old.
  for (const name of elsewhere.keys()) assert.ok(pages.some(([, text]) => text.replace(/\s+/g, ' ').includes(`**${name}**`)), name)
})

test('the search with Ctrl+K knows every question on its page, in the same order', () => {
  const page = readFileSync(new URL('../docs/guide/questions.md', import.meta.url), 'utf8')
  const app = readFileSync(new URL('../app/questions.blood', import.meta.url), 'utf8')
  const headings = Array.from(page.matchAll(/^## (.+)$/gm), m => m[1])
  assert.equal(headings.length, 30)
  assert.deepEqual(Array.from(app.matchAll(/Question \{ title: "([^"]+)"/g), m => m[1]), headings)
  // Another answer that a text names is one of them too.
  for (const [, name] of page.matchAll(/(?:[Rr]ead|see) "([^"]+)"/g)) assert.ok(headings.includes(name), name)
})

test('Ctrl+K and links in the guide open the same definitions, each with a way into the app', (t) => {
  const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
  const page = read('docs/guide/words.md')
  const entries = page.split(/^## /m).slice(1)
  const titles = entries.map(entry => entry.split('\n')[0])
  const app = read('app/words.blood').match(/GUIDE_WORDS: [^=]+= \[([^\]]+)/)[1]
  assert.deepEqual(Array.from(app.matchAll(/"([^"]+)"/g), m => m[1]), titles)
  for (const entry of entries) assert.match(entry, /\]\(app\)/)
  const { guide, build } = site(t)
  writeFileSync(join(guide, 'words.md'), page)
  const index = join(guide, 'README.md')
  writeFileSync(index, '# Test\n\n[A bus](words.md#bus) and [rate](words.md#sample-rate)')
  const html = build()
  for (const [label, title] of [['A bus', 'Bus'], ['rate', 'Sample rate']]) {
    assert.ok(html.includes(`<a href="#guide-words" data-heading="${titles.indexOf(title) + 1}">${label}</a>`))
  }
  writeFileSync(index, '# Test\n\n[Wrong](words.md#missing)')
  assert.throws(build, /README\.md.*words\.md#missing/)
})

test('wrapped text, lists, tables and links use known elements with escaped contents', (t) => {
  const { guide, build } = site(t)
  writeFileSync(join(guide, 'README.md'), [
    '# A & B', '## Setup', '**Two\nlines** and `<audio>`.', '- drums\n  and bass\n- keys',
    '1. press\n   play\n2. stop', '| Key | Action |\n| --- | --- |\n| **A** | [Help](Help.md) |',
    '[More](https://example.org/?a=1&b=2)', '[Mix & match](app)',
  ].join('\r\n\r\n'))
  writeFileSync(join(guide, 'Help.md'), '# Help')
  const html = build()
  for (const expected of [
    '<main><article id="guide-README" hidden><h1>A &amp; B</h1>', '<h2>Setup</h2>',
    '<p><strong>Two lines</strong> and <code>&lt;audio&gt;</code>.</p>',
    '<ul><li>drums and bass</li><li>keys</li></ul>', '<ol><li>press play</li><li>stop</li></ol>',
    '<th>Key</th> <th>Action</th>', '<td><strong>A</strong></td> <td><a href="#guide-Help">Help</a></td>',
    '<a href="https://example.org/?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">More</a>',
    '<button type="button" class="command">Mix &amp; match</button>',
  ]) assert.ok(html.includes(expected), expected)
})

test('unsupported Markdown, missing targets and unsafe links stop the build', (t) => {
  const { guide, build } = site(t)
  for (const block of [
    '# Another title', '### Deep heading', '- a\n  - nested', '1. one\n3. three', '    indented',
    '```js\nalert(1)\n```', '> Quote', '---', '*italic*', '**unfinished', '~~deleted~~', '`code',
    '| Key | Value |\n| --- | --- |\n| Missing |', '<script>alert(1)</script>', '[missing](file.md)',
    '[link](javascript:alert)', '[link](//example.org)', '[link](https://)', '![bad](../private.png)',
    '![missing](missing.png)', '![remote](https://example.org/photo.png)',
  ]) {
    writeFileSync(join(guide, 'README.md'), '# Test\n\n' + block)
    assert.throws(build, /README\.md|missing\.png/, block)
  }
})

test('the site brings the licence of Bloodsynth, also for use without the internet', (t) => {
  const { root, guide, build } = site(t)
  writeFileSync(join(guide, 'README.md'), '# Guide\n')
  mkdirSync(join(root, 'bloodsynth'))
  cpSync(new URL('../bloodsynth/LICENSE', import.meta.url), join(root, 'bloodsynth/LICENSE'))
  build()
  assert.match(readFileSync(join(root, 'dist/bloodsynth/LICENSE.txt'), 'utf8'), /MIT License[^]*2026 The Emonad Foundation/)
  assert.ok(readFileSync(join(root, 'dist/sw.js'), 'utf8').includes('"bloodsynth/LICENSE.txt"'))
})

test('the site brings the licence and the credit of KONTRA', (t) => {
  const { root, guide, build } = site(t)
  writeFileSync(join(guide, 'README.md'), '# Guide\n')
  mkdirSync(join(root, 'multisample'))
  for (const name of ['LICENSE-Apache-2.0.txt', 'NOTICE']) cpSync(new URL('../multisample/' + name, import.meta.url), join(root, 'multisample', name))
  build()
  assert.match(readFileSync(join(root, 'dist/multisample/LICENSE-Apache-2.0.txt'), 'utf8'), /Apache License/)
  assert.match(readFileSync(join(root, 'dist/multisample/NOTICE.txt'), 'utf8'), /Copyright 2026 DerpcatMusic and contributors/)
  assert.ok(readFileSync(join(root, 'dist/sw.js'), 'utf8').includes('"multisample/NOTICE.txt"'))
})

test('the site brings the licences and the credit of the six operators', (t) => {
  const { root, guide, build } = site(t)
  writeFileSync(join(guide, 'README.md'), '# Guide\n')
  mkdirSync(join(root, 'drip'))
  for (const name of ['LICENSE', 'LICENSE-Apache-2.0.txt', 'NOTICE']) cpSync(new URL('../drip/' + name, import.meta.url), join(root, 'drip', name))
  build()
  assert.match(readFileSync(join(root, 'dist/drip/LICENSE.txt'), 'utf8'), /MIT License/)
  assert.match(readFileSync(join(root, 'dist/drip/LICENSE-Apache-2.0.txt'), 'utf8'), /Apache License/)
  assert.match(readFileSync(join(root, 'dist/drip/NOTICE.txt'), 'utf8'), /Copyright 2012-2013 Google Inc\./)
  assert.ok(readFileSync(join(root, 'dist/sw.js'), 'utf8').includes('"drip/LICENSE-Apache-2.0.txt"'))
})

test('the site brings the licence and the credit of PoraUI', (t) => {
  const { root, guide, build } = site(t)
  writeFileSync(join(guide, 'README.md'), '# Guide\n')
  cpSync(new URL('../poraui', import.meta.url), join(root, 'poraui'), { recursive: true })
  build()
  assert.match(readFileSync(join(root, 'dist/poraui/LICENSE.txt'), 'utf8'), /Apache License/)
  assert.match(readFileSync(join(root, 'dist/poraui/NOTICE.txt'), 'utf8'), /PoraUI contributors/)
})

test('the site brings the licence and the notices of PoraUI', (t) => {
  const { root, guide, build } = site(t)
  writeFileSync(join(guide, 'README.md'), '# Guide\n')
  cpSync(new URL('../poraui', import.meta.url), join(root, 'poraui'), { recursive: true })
  build()
  assert.match(readFileSync(join(root, 'dist/poraui/LICENSE.txt'), 'utf8'), /Apache License/)
  assert.match(readFileSync(join(root, 'dist/poraui/NOTICE.txt'), 'utf8'), /PoraUI contributors/)
  assert.ok(readFileSync(join(root, 'dist/sw.js'), 'utf8').includes('"poraui/NOTICE.txt"'))
})

test('the offline blood-sound notice includes the licence and every recording credit', t => {
  const { root, guide, build } = site(t)
  writeFileSync(join(guide, 'README.md'), '# Guide\n')
  mkdirSync(join(root, 'bloodsound'))
  const names = ['NOTICE', 'LICENSE', 'THIRD-PARTY-NOTICES.md']
  for (const name of names) cpSync(new URL('../bloodsound/' + name, import.meta.url), join(root, 'bloodsound', name))
  build()
  const notice = readFileSync(join(root, 'dist/bloodsound/NOTICE.txt'), 'utf8')
  for (const name of names) assert.ok(notice.includes(readFileSync(join(root, 'bloodsound', name), 'utf8')))
  assert.ok(readFileSync(join(root, 'dist/sw.js'), 'utf8').includes('"bloodsound/NOTICE.txt"'))
})

test('the site brings the licence and the notices of PoraUI', (t) => {
  const { root, guide, build } = site(t)
  writeFileSync(join(guide, 'README.md'), '# Guide\n')
  mkdirSync(join(root, 'poraui'))
  for (const name of ['LICENSE', 'NOTICE']) cpSync(new URL('../poraui/' + name, import.meta.url), join(root, 'poraui', name))
  build()
  assert.match(readFileSync(join(root, 'dist/poraui/LICENSE.txt'), 'utf8'), /Apache License/)
  assert.match(readFileSync(join(root, 'dist/poraui/NOTICE.txt'), 'utf8'), /Porabuild/)
  assert.ok(readFileSync(join(root, 'dist/sw.js'), 'utf8').includes('"poraui/NOTICE.txt"'))
})
