// The card with a turning wheel that says that a track is being loaded.

/** The browser has drawn what was just changed. A page in the background draws nothing, so it does not wait long. */
const drawn = () => new Promise((resolve) => {
  requestAnimationFrame(() => setTimeout(resolve))
  setTimeout(resolve, 200)
})

/** `card` is the element to show, `detail` the line in it that says what is being done, and `button` stops what can be stopped. */
export function createLoading(card, detail, button) {
  let running = 0

  /** Shows the card until the returned function is called. With several at once, it stays until the last one ends. */
  function start() {
    if (!running++) detail.textContent = ''
    card.hidden = false
    return () => {
      card.hidden = !--running
    }
  }

  return {
    start,
    /** Shows the card now, and returns a job that hides it again after `work`. */
    around(work) {
      const end = start()
      return async () => {
        try {
          // The work can hold up the page for seconds, and nothing new is drawn then.
          await drawn()
          return await work()
        } finally {
          end()
        }
      }
    },
    /** Shows the button for as long as `stop` can end the work: until the returned function is called. */
    cancellable(stop) {
      button.onclick = () => {
        button.hidden = true
        stop()
      }
      button.hidden = false
      return () => {
        button.hidden = true
      }
    },
    /** Says what is being done. The last text stays until there is another. */
    tell(text) {
      if (running && text) detail.textContent = text
    },
  }
}
