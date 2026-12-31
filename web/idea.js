// An idea caught on the phone: its name, and its way to the computer.

/** The name of an idea: the day and the time, as people write them here. */
export const ideaName = (time, language) =>
  `Idea, ${time.toLocaleString(language, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`

/**
 * Gives a file to the share menu, or downloads it where there is none or it refuses: Chrome shares only the kinds of files it
 * knows. Resolves to 'shared', 'downloaded', or 'closed' if the person closed the menu.
 */
export async function handOver(blob, name, { download, browser = navigator }) {
  const files = [new File([blob], name, { type: 'application/octet-stream' })]
  if (browser.canShare?.({ files })) {
    try {
      await browser.share({ files })
      return 'shared'
    } catch (error) {
      if (error.name === 'AbortError') return 'closed'
    }
  }
  download(blob, name)
  return 'downloaded'
}
