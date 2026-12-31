# Adding a language

Bloodline keeps interface text in two meaning-keyed tables, with English (`en`) as the source and automatic fallback:

- `app/i18n.blood` for the interface drawn in WebAssembly (bar, Preferences, grouped menu chrome, screen-reader names).
- `web/i18n.js` for messages produced by the browser host (`web/`).

German (`de`) and Spanish (`es`) are the first translations. Dutch (`nl`, code 6) has its tables in files of their own, `app/i18n_nl.blood` and
`web/i18n-nl.js`. All are marked unreviewed until a native speaker has read them.

## Add a language to the app table

Add a variant to `Language` (for example `Fr`). Update `language_from_code`, `language_to_code`, `language_tag`, `language_name`, `language_reviewed` (start with `false`), `language_label` (include an unreviewed marker until reviewed), and `all_languages`.

Add a `<tag>_text(key: str) -> Option<str>` table covering every key in `all_text_keys()`. Missing keys automatically fall back to English. Then update `tr`, `tr_has`, `plural_key`, `decimal_sep`, and `fmt_date` for the new language's rules.

## Add a language to the web table

Add an entry to `LANGUAGES` with the same numeric `code`, BCP 47 `tag`, `name`, `nativeName`, and `reviewed: false`.

Add a matching object in `MESSAGES` covering every key in `MESSAGES.en`. Update `formatDecimal` and `formatDate` if the language uses a different decimal separator or date order.

## Mark as reviewed

After a native speaker reads every string, set `language_reviewed` to `true` (and remove the unreviewed marker from `language_label`) in `app/i18n.blood`, and set `reviewed: true` in `web/i18n.js`.

## Formatting and input rules

- Word order: placeholders use `{0}`, `{1}` and may be reordered freely in each translation (`tr2`, `t`).
- Plurals: choose singular and plural keys via `plural_key` and `tr_count` in Blood, and `tCount` in JavaScript.
- Decimals and dates: display numbers with `fmt_decimal` or `formatDecimal`, and dates with `fmt_date` or `formatDate`. Typed numbers are always parsed with both `.` and `,` via `parse_locale_f64` or `parseLocaleNumber`.
- Live switching: choosing a language in Preferences, Appearance switches immediately with no reload and persists in `localStorage` via `web/settings.js` and the `app_language` export.

## Check your work

Run `blood test app/i18n_tests.blood`, `node --test web/i18n.test.mjs`, and `node tools/build.mjs app` before opening a pull request. The tests verify key completeness against English, English fallback on missing keys, plural rules and reordered placeholders, locale number and date formatting, bidirectional `.` and `,` parsing, live switching via `app_language`, and layout fit at 1280 by 720 with strings 40% longer.
