// A held mute belongs to the running engine. Dismissing messages or changing songs must leave its action available.
export function guardNotice(offers, draw, resume) {
  let text = ''
  function clear() {
    if (!text) return
    offers.delete(text)
    text = ''
    draw()
  }
  return {
    get text() { return text },
    visible(lines, update) { return [text, ...lines, update].filter(Boolean) },
    show(message) {
      if (text) offers.delete(text)
      text = message
      offers.set(text, ['Go on', () => {
        clear()
        resume()
      }])
      draw()
    },
    clear,
  }
}
