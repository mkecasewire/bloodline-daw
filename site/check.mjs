// After node tools/build.mjs, run node site/check.mjs. No network access needed.
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'

const local = (path) => new URL(path, import.meta.url)
const html = readFileSync(local('index.html'), 'utf8')
const css = readFileSync(local('style.css'), 'utf8')
const repo = 'https://github.com/mkecasewire/bloodline-daw'

// This page uses quoted attributes. Check GitHub routes offline and resolve
// references to repository files against this checkout.
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
assert.equal(new Set(ids).size, ids.length, 'Duplicate id')
const links = [...html.matchAll(/<(a|link)\b[^>]*>/g)]
const destinations = new Set()
for (const [tag, kind] of links) {
  const url = tag.match(/\shref="([^"]+)"/)?.[1]
  assert.ok(url, `Missing href in ${tag}`)
  destinations.add(url)
  if (kind === 'link') {
    assert.match(url, /^(?:\.\/)?style\.css$/)
  } else if (url.startsWith('#')) {
    assert.ok(ids.includes(url.slice(1)), `Missing destination ${url}`)
  } else if (url.startsWith(repo)) {
    const path = url.slice(repo.length)
    if (path.startsWith('/blob/main/')) {
      const file = path.slice('/blob/main/'.length)
      assert.match(file, /^(?:[\w-]+\/)*[\w.-]+$/)
      assert.ok(statSync(local('../' + file)).isFile(), url)
    } else {
      assert.match(path, /^(?:\/(?:issues|pulls|pull\/[1-9]\d*)?)?$/, url)
    }
  } else {
    assert.match(url, /^(?:\.\.\/dist\/|(?:arrangement|detail)\.png)$/)
    assert.ok(statSync(local(url.endsWith('/') ? url + 'index.html' : url)).isFile(), url)
  }
}
assert.ok(destinations.has('../dist/'), 'Missing link to the app')
assert.ok(destinations.has('style.css') || destinations.has('./style.css'), 'Missing stylesheet')
for (const [, path] of css.matchAll(/url\(\s*["']?([^"')\s]+)/g)) {
  assert.match(path, /^(?:\.\/)?[\w-]+\.svg$/)
  assert.ok(statSync(local(path)).isFile(), path)
}

const headings = [...html.matchAll(/<h([1-6])\b[^>]*>(.*?)<\/h\1>/gs)]
assert.equal(headings.length, html.match(/<h\d\b/g)?.length, 'Invalid heading')
assert.equal(headings.filter((m) => m[1] === '1').length, 1, 'Expected one h1')
let previous = 0
for (const [tag, level, text] of headings) {
  assert.ok(Number(level) <= previous + 1, `Skipped heading level at ${tag}`)
  assert.ok(text.replace(/<[^>]+>/g, '').trim(), `Empty heading ${tag}`)
  previous = Number(level)
}

const images = html.match(/<img\b[^>]*>/g)
assert.ok(images, 'Missing screenshot')
for (const tag of images) {
  const src = tag.match(/\ssrc="([^"]+)"/)?.[1]
  assert.match(src, /^(?:\.\/)?(?:[\w-]+\/)*[\w-]+\.png$/)
  assert.match(tag, /\salt="[^"]+"/)
  const png = readFileSync(local(src))
  assert.ok(png.length <= 450_000, `${src} exceeds 450 KB`)
  assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a', src)
  const width = png.readUInt32BE(16)
  const height = png.readUInt32BE(20)
  assert.ok(width > 0 && width <= 3000 && height > 0, src)
  assert.equal(Number(tag.match(/\swidth="(\d+)"/)?.[1]), width, src)
  assert.equal(Number(tag.match(/\sheight="(\d+)"/)?.[1]), height, src)
}

// WCAG 2.2, 1.4.3. Check text at the normal size in both palettes.
function luminance(hex) {
  assert.match(hex, /^#[\da-f]{6}$/i)
  const [r, g, b] = hex.slice(1).match(/../g).map((channel) => {
    const n = parseInt(channel, 16) / 255
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const schemes = css.split(/@media\s*\(prefers-color-scheme:\s*dark\)/)
assert.equal(schemes.length, 2, 'Expected light and dark styles')
for (const scheme of schemes) {
  const root = scheme.match(/:root\s*\{([^}]+)\}/)?.[1]
  assert.ok(root, 'Expected palette on :root')
  const colors = new Map([...root.matchAll(/--([\w-]+):\s*(#[\da-f]+)/gi)].map(([, key, hex]) => [key, hex]))
  function check(text, background) {
    const a = luminance(colors.get(text)) + 0.05
    const b = luminance(colors.get(background)) + 0.05
    const ratio = Math.max(a / b, b / a)
    assert.ok(ratio >= 4.5, `${text} on ${background} has contrast ${ratio.toFixed(2)}`)
  }
  for (const text of ['ink', 'muted', 'accent']) {
    check(text, 'paper')
    check(text, 'panel')
  }
  check('on-accent', 'accent')
}
console.log(`Checked ${links.length} links, ${headings.length} headings, ${images.length} PNG(s) and both palettes.`)
