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

test('the search with Ctrl+K knows every question on its page, in the same order', () => {
  const page = readFileSync(new URL('../docs/guide/questions.md', import.meta.url), 'utf8')
  const app = readFileSync(new URL('../app/questions.blood', import.meta.url), 'utf8')
  const headings = Array.from(page.matchAll(/^## (.+)$/gm), m => m[1])
  assert.equal(headings.length, 30)
  assert.deepEqual(Array.from(app.matchAll(/Question \{ title: "([^"]+)"/g), m => m[1]), headings)
  // Another answer that a text names is one of them too.
  for (const [, name] of page.matchAll(/(?:[Rr]ead|see) "([^"]+)"/g)) assert.ok(headings.includes(name), name)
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
