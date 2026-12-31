// Keep estimates out of the sample list until the user accepts the group.
// Temporary preview ids between -1 and 0 cannot coincide with file or loop ids.
export function partsPreview(preview) {
  let pending, selected = 0
  function clear() {
    if (selected) preview().select(0)
    selected = 0
    pending = undefined
  }
  function sample(id) {
    if (!pending || !id || id !== selected) return
    const { parts, offset, duration } = pending
    const { rate, channels } = parts[-8 * id - 1]
    const first = Math.round(offset * rate)
    const end = first + Math.round(duration * rate)
    return { rate, channels: channels.map((c) => c.subarray(first, end)) }
  }
  return {
    sample, clear, playing: () => selected,
    stage(parts, offset, duration, accept) { pending = { parts, offset, duration, accept } },
    control(part) {
      if (!pending) return
      if (part === 6) {
        const { accept } = pending
        clear()
        accept()
        return
      }
      if (part === 5) {
        selected = 0
        preview().select(0)
        return
      }
      selected = -part / 8
      preview().select(selected)
      preview().play()
    },
  }
}
