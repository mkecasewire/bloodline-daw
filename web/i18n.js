// Translations, locale formatting, and bidirectional number parsing for web/.
// English is the source language and fallback for any missing key.

import { NL_MESSAGES } from './i18n-nl.js'

export const LANGUAGES = [
  { code: 0, tag: 'en', name: 'English', nativeName: 'English', reviewed: true },
  { code: 1, tag: 'de', name: 'German', nativeName: 'Deutsch', reviewed: false },
  { code: 2, tag: 'es', name: 'Spanish', nativeName: 'Español', reviewed: false },
  { code: 6, tag: 'nl', name: 'Dutch', nativeName: 'Nederlands', reviewed: false },
]

export const MESSAGES = {
  en: {
    'settings.readFailed': 'The saved settings could not be read.',
    'settings.saveFailed': 'The settings could not be saved.',
    'status.saved': 'Saved',
    'status.saving': 'Saving',
    'status.notSaved': 'Not saved',
    'status.ready': 'Ready',
    'status.loading': 'Loading Bloodline…',
    'status.audioUnavailable': 'Audio could not start in this browser.',
    'storage.kept': 'The browser will keep your projects.',
    'storage.refused': 'The browser did not grant persistent storage.',
    'plugins.foundOne': '1 plugin found.',
    'plugins.foundOther': '{0} plugins found.',
    'fmt.orderPair': '{0} of {1}',
  },
  // Unreviewed German draft; a native speaker should read it before setting reviewed: true.
  de: {
    'settings.readFailed': 'Die gespeicherten Einstellungen konnten nicht gelesen werden.',
    'settings.saveFailed': 'Die Einstellungen konnten nicht gespeichert werden.',
    'status.saved': 'Gespeichert',
    'status.saving': 'Speichert',
    'status.notSaved': 'Ungespeichert',
    'status.ready': 'Bereit',
    'status.loading': 'Bloodline wird geladen…',
    'status.audioUnavailable': 'Audio konnte in diesem Browser nicht gestartet werden.',
    'storage.kept': 'Der Browser behält deine Projekte.',
    'storage.refused': 'Der Browser hat dauerhaften Speicher nicht erlaubt.',
    'plugins.foundOne': '1 Plugin gefunden.',
    'plugins.foundOther': '{0} Plugins gefunden.',
    'fmt.orderPair': '{1}: {0}',
  },
  // Unreviewed Spanish draft; a native speaker should read it before setting reviewed: true.
  es: {
    'settings.readFailed': 'No se pudieron leer los ajustes guardados.',
    'settings.saveFailed': 'No se pudieron guardar los ajustes.',
    'status.saved': 'Guardado',
    'status.saving': 'Guardando',
    'status.notSaved': 'Sin guardar',
    'status.ready': 'Listo',
    'status.loading': 'Cargando Bloodline…',
    'status.audioUnavailable': 'No se pudo iniciar el audio en este navegador.',
    'storage.kept': 'El navegador conservará tus proyectos.',
    'storage.refused': 'El navegador no concedió almacenamiento persistente.',
    'plugins.foundOne': '1 plugin encontrado.',
    'plugins.foundOther': '{0} plugins encontrados.',
    'fmt.orderPair': '{1}: {0}',
  },
  nl: NL_MESSAGES,
}

/** Returns the language metadata for a numeric code, defaulting to English (0). */
export function languageFromCode(code) {
  return LANGUAGES.find((item) => item.code === code) ?? LANGUAGES[0]
}

/** Returns the BCP 47 tag for a language code or tag. */
export function languageTag(lang) {
  if (typeof lang === 'number') return languageFromCode(lang).tag
  return LANGUAGES.some((item) => item.tag === lang) ? lang : 'en'
}

/** Returns whether a native speaker has reviewed the given language. */
export function isReviewed(lang) {
  const tag = languageTag(lang)
  return LANGUAGES.find((item) => item.tag === tag)?.reviewed ?? false
}

/** Looks up a message by meaning key, falling back to English, and replaces `{0}`, `{1}`, ... */
export function t(lang, key, ...args) {
  const tag = languageTag(lang)
  const template = MESSAGES[tag]?.[key] ?? MESSAGES.en[key] ?? key
  return template.replace(/\{(\d+)\}/g, (match, index) => (index < args.length ? String(args[index]) : match))
}

/** Picks the singular or plural message key for `n` in `lang` and formats `{0}` as `n`. */
export function tCount(lang, n, oneKey, otherKey) {
  return t(lang, n === 1 ? oneKey : otherKey, n)
}

/** Formats a finite number using `.` for English and `,` for the other languages. */
export function formatDecimal(lang, value, decimals = 1) {
  if (!Number.isFinite(value)) return '0'
  const fixed = value.toFixed(decimals)
  return languageTag(lang) === 'en' ? fixed : fixed.replace('.', ',')
}

/** Formats a calendar date in the language's usual order. */
export function formatDate(lang, date) {
  const y = String(date.getUTCFullYear()).padStart(4, '0')
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  const tag = languageTag(lang)
  if (tag === 'de') return `${d}.${m}.${y}`
  if (tag === 'es') return `${d}/${m}/${y}`
  if (tag === 'nl') return `${d}-${m}-${y}`
  return `${y}-${m}-${d}`
}

/** Parses a decimal number typed with either `.` or `,`. Returns null on invalid input. */
export function parseLocaleNumber(text) {
  if (typeof text !== 'string') return null
  const trimmed = text.trim()
  if (!trimmed || trimmed.length > 64) return null
  const match = trimmed.match(/^([+-]?)([0-9.,]+)$/)
  if (!match) return null
  const sign = match[1] === '-' ? -1 : 1
  const body = match[2]
  const lastDot = body.lastIndexOf('.')
  const lastComma = body.lastIndexOf(',')
  const dotCount = (body.match(/\./g) ?? []).length
  const commaCount = (body.match(/,/g) ?? []).length
  let normalized = body
  if (lastDot >= 0 && lastComma >= 0) {
    if (lastDot > lastComma) {
      if (dotCount > 1) return null
      normalized = body.replaceAll(',', '')
    } else {
      if (commaCount > 1) return null
      normalized = body.replaceAll('.', '').replace(',', '.')
    }
  } else if (lastComma >= 0) {
    if (commaCount > 1) return null
    normalized = body.replace(',', '.')
  } else if (dotCount > 1) {
    return null
  }
  if (!/\d/.test(normalized)) return null
  const value = Number(normalized)
  return Number.isFinite(value) ? sign * value : null
}

/** Reads and persists the chosen language code in `settings`. */
export function openLanguage(settings) {
  const saved = settings.get('language')
  let code = LANGUAGES.some((item) => item.code === saved) ? saved : 0
  return {
    code: () => code,
    tag: () => languageTag(code),
    set(next) {
      if (!LANGUAGES.some((item) => item.code === next)) return false
      code = next
      settings.set('language', code)
      return true
    },
  }
}
