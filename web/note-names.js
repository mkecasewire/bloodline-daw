// How notes are called, as chosen in Preferences. The numbers are those of `NoteNames.code` in `app/note_names.blood`: C D E,
// the same with H and B as in Germany, and do re mi, each with middle C as C3, C4 or C5. Files keep the usual names.
export const NOTE_CHOICES = [0, 1, 2, 3, 4, 5, 6, 7, 8]
const USUAL = 1
const SYLLABLES = { C: 'do', D: 're', E: 'mi', F: 'fa', G: 'sol', A: 'la', B: 'si' }
let now = USUAL

/** Takes the choice that is stored, or the usual one if there is none or it is damaged. Returns it. */
export const readNoteNames = (settings) => (now = NOTE_CHOICES.includes(settings.get('notes')) ? settings.get('notes') : USUAL)

/** Changes the choice and stores it. */
export function setNoteNames(settings, code) {
  if (!NOTE_CHOICES.includes(code)) return false
  now = code
  settings.set('notes', code)
  return true
}

/** The usual name of a note or a chord, such as B♭m7, as it is shown. */
export function shownNote(usual) {
  const way = Math.floor(now / 3)
  if (way === 1) return usual.replace(/^(A[#♯]|B[b♭]|B)/, (name) => (name === 'B' ? 'H' : 'B'))
  return way === 2 ? usual.replace(/^[A-G]/, (letter) => SYLLABLES[letter]) : usual
}

/** A key of the keyboard with its octave, by its usual name without one. */
export const shownKey = (usual, key) => `${shownNote(usual)}${Math.floor(key / 12) - 2 + (now % 3)}`
