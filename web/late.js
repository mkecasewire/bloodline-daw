// Scripts that the first picture does not need. They are loaded when something in them is first used.

/** Says what to do when a script cannot be loaded. The browser's own words name only the address. */
const loading = (load) => load().catch((cause) => {
  throw Error('A part of Bloodline could not be loaded. Check the connection and try again, or reload the page.', { cause })
})

/** The functions of a script. Each answers with a promise. */
export const late = (load) => new Proxy({}, {
  get: (_, name) => async (...args) => (await loading(load))[name](...args),
})

/**
 * Something that `make` makes from a late script with its first call: an object or a function. Later calls go straight to it.
 * Calls of the names in `idle` answer nothing before it is there, and do not load it: nothing runs yet that could be stopped or
 * asked. Calls keep their order while the script loads. `report` is told if it cannot be loaded, and the next call tries again.
 */
export function tool(report, make, ...idle) {
  let made, ready
  function call(use, name) {
    if (made) return use(made)
    const quiet = idle.includes(name)
    if (!ready && quiet) return
    ready ??= loading(make).then((it) => (made = it))
    const answer = ready.then(use, (error) => {
      ready = undefined
      if (!quiet) report(error.message)
    })
    if (!quiet) return answer
  }
  return new Proxy(() => {}, {
    // Not a promise itself, though it answers to every name.
    get: (_, name) => name === 'then' ? undefined : (...args) => call((it) => it[name](...args), name),
    apply: (_, self, args) => call((it) => it(...args)),
  })
}
