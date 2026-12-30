// Bloodline: the elements of clips are only for the keyboard and screen readers; the pointer does not reach them. Moving
// hundreds of them costs more than a frame has time for, so while they move on and on they stay and follow after it.
const SETTLE_MS = 150

export const isClip = (control) => !!control.value?.startsWith('\u0001clip')

const alike = (a, b) => a.length === b.length && a.every((x, i) => {
  const y = b[i]
  return x === y || (x.id === y.id && x.flags === y.flags && x.name === y.name && x.value === y.value && x.rect.every((v, k) => v === y.rect[k]))
})

/**
 * Returns a function that takes the controls of a frame and its focus, and gives the controls that the page should have now.
 * It calls `later(ms)` when the page has to ask again. Controls that did not change are the same objects as before.
 */
export function settling(later, now = () => performance.now()) {
  let shown = [], seen = [], focus = null, movedAt = -Infinity
  return (controls, nextFocus) => {
    const clips = controls.filter(isClip)
    const moved = !alike(clips, seen)
    // One change is shown at once. Only what goes on moving waits.
    const waits = clips.length > 0 && shown.length > 0 && nextFocus === focus && now() - movedAt < SETTLE_MS && !alike(clips, shown)
    if (moved) {
      movedAt = now()
      seen = clips
    }
    focus = nextFocus
    if (waits) later(SETTLE_MS)
    else if (!alike(clips, shown)) shown = clips
    if (!clips.length) return controls
    const at = controls.indexOf(clips[0])
    return [...controls.slice(0, at), ...shown, ...controls.slice(at).filter((control) => !isClip(control))]
  }
}
