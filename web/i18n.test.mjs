import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import {
  formatDate,
  formatDecimal,
  isReviewed,
  languageFromCode,
  languageTag,
  LANGUAGES,
  MESSAGES,
  openLanguage,
  parseLocaleNumber,
  t,
  tCount,
} from './i18n.js'
import { openSettings } from './settings.js'
import { instantiate } from './wasm.js'

function memoryStorage(initial = null) {
  let value = initial
  return {
    getItem: () => value,
    setItem: (_key, next) => {
      value = next
    },
    raw: () => value,
  }
}

test('German, Spanish and Dutch message tables cover every English key and are marked unreviewed', () => {
  const englishKeys = Object.keys(MESSAGES.en)
  assert.ok(englishKeys.length > 0)
  for (const lang of LANGUAGES) {
    assert.ok(MESSAGES[lang.tag], `missing table for ${lang.tag}`)
    const missing = englishKeys.filter((key) => !(key in MESSAGES[lang.tag]))
    assert.deepEqual(missing, [], `missing keys for ${lang.tag}`)
  }
  assert.equal(isReviewed('en'), true)
  assert.equal(isReviewed('de'), false)
  assert.equal(isReviewed('es'), false)
  assert.equal(isReviewed('nl'), false)
})

test('Dutch has the same placeholders as English', () => {
  const placeholders = (text) => (text.match(/\{\d+\}/g) ?? []).sort()
  for (const key of Object.keys(MESSAGES.en)) {
    assert.deepEqual(placeholders(MESSAGES.nl[key]), placeholders(MESSAGES.en[key]), key)
  }
})

test('missing keys fall back to English and placeholders can reorder', () => {
  assert.equal(t('de', 'status.saved'), 'Gespeichert')
  assert.equal(t('es', 'status.saved'), 'Guardado')
  assert.equal(t('nl', 'status.saved'), 'Bewaard')
  assert.equal(t('de', 'missing.key'), 'missing.key')
  assert.equal(t('en', 'fmt.orderPair', 2, 5), '2 of 5')
  assert.equal(t('de', 'fmt.orderPair', 2, 5), '5: 2')
  assert.equal(t('es', 'fmt.orderPair', 2, 5), '5: 2')
  assert.equal(tCount('en', 1, 'plugins.foundOne', 'plugins.foundOther'), '1 plugin found.')
  assert.equal(tCount('en', 4, 'plugins.foundOne', 'plugins.foundOther'), '4 plugins found.')
  assert.equal(tCount('de', 1, 'plugins.foundOne', 'plugins.foundOther'), '1 Plugin gefunden.')
  assert.equal(tCount('de', 4, 'plugins.foundOne', 'plugins.foundOther'), '4 Plugins gefunden.')
  assert.equal(tCount('es', 1, 'plugins.foundOne', 'plugins.foundOther'), '1 plugin encontrado.')
  assert.equal(tCount('es', 4, 'plugins.foundOne', 'plugins.foundOther'), '4 plugins encontrados.')
  assert.equal(tCount('nl', 0, 'plugins.foundOne', 'plugins.foundOther'), '0 plugins gevonden.')
  assert.equal(tCount('nl', 1, 'plugins.foundOne', 'plugins.foundOther'), '1 plugin gevonden.')
})

test('locale decimal/date formatting and bidirectional number parsing accept dot and comma', () => {
  assert.equal(formatDecimal('en', 120.5, 2), '120.50')
  assert.equal(formatDecimal('de', 120.5, 2), '120,50')
  assert.equal(formatDecimal('es', 120.5, 2), '120,50')
  assert.equal(formatDecimal('nl', 120.5, 2), '120,50')
  assert.equal(formatDecimal('de', Number.NaN, 2), '0')

  const date = new Date(Date.UTC(2026, 3, 9))
  assert.equal(formatDate('en', date), '2026-04-09')
  assert.equal(formatDate('de', date), '09.04.2026')
  assert.equal(formatDate('es', date), '09/04/2026')
  assert.equal(formatDate('nl', date), '09-04-2026')

  assert.equal(parseLocaleNumber('120.5'), 120.5)
  assert.equal(parseLocaleNumber('120,5'), 120.5)
  assert.equal(parseLocaleNumber(' -3,25 '), -3.25)
  assert.equal(parseLocaleNumber('1.234,5'), 1234.5)
  assert.equal(parseLocaleNumber('1,234.5'), 1234.5)
  assert.equal(parseLocaleNumber(''), null)
  assert.equal(parseLocaleNumber('nope'), null)
  assert.equal(parseLocaleNumber('1.2.3'), null)
  assert.equal(parseLocaleNumber('1,2,3'), null)
  assert.equal(parseLocaleNumber('.,'), null)
})

test('openLanguage persists through settings and defaults to English on bad data', () => {
  const store = memoryStorage()
  const first = openLanguage(openSettings(() => store))
  assert.equal(first.code(), 0)
  assert.equal(first.tag(), 'en')
  assert.equal(first.set(1), true)
  assert.equal(first.set(99), false)
  assert.equal(languageTag(first.code()), 'de')

  const reloaded = openLanguage(openSettings(() => store))
  assert.equal(reloaded.code(), 1)
  assert.equal(reloaded.tag(), 'de')
  assert.equal(reloaded.set(6), true)
  assert.equal(reloaded.tag(), 'nl')
  assert.equal(languageFromCode(99).tag, 'en')

  const damaged = openLanguage(openSettings(() => memoryStorage('{"language": 42}')))
  assert.equal(damaged.code(), 0)
})

test('app_language switches live without trapping and handles bad handles', () => {
  const wasmPath = new URL('../dist/app.wasm', import.meta.url)
  assert.ok(existsSync(wasmPath), 'dist/app.wasm must be built first')
  const module = new WebAssembly.Module(readFileSync(wasmPath))
  const x = instantiate(module)
  const h = x.open_surface(1280, 720, 0)
  assert.equal(x.app_language(h, 99), 0)
  assert.equal(x.app_language(h, 1), 1)
  assert.equal(x.app_language(h, 99), 1)
  assert.equal(x.app_language(h, 2), 2)
  assert.equal(x.app_language(h, 6), 6)
  assert.equal(x.app_language(h, 0), 0)
  assert.equal(x.app_language(0n, 1), 0)
})
