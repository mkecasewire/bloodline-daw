// Only the installed program can get or run the model. The page gives it one pair of tensors at a time.
function validState(value) {
  if (!value || !['none', 'partial', 'ready'].includes(value.state)) return false
  const { bytes, have, room } = value
  return [bytes, have, room].every(Number.isSafeInteger) && bytes > 0 && room >= 0 &&
    have >= 0 && have <= bytes && (value.state !== 'ready' || have === bytes)
}

function checked(answer) {
  if (answer === 'stopped') throw new DOMException('Stopped.', 'AbortError')
  if (answer === 'memory') throw Error('Not enough memory to split this recording with AI.')
  if (answer === 'broken' || answer === false) throw Error('The installed program could not run Stem Fission.')
  if (typeof answer?.error === 'string') throw Error(answer.error)
  return answer
}

/** The worker returns Drums, Bass, Voice and Rest, in that order, at the original rate and length. */
async function separateRecording(sample, run, progress, signal) {
  const { unmix } = await import('./unmix.js')
  signal.throwIfAborted()
  return unmix(sample, run, progress, signal)
}

/** start only checks availability. Call fetch only after the user agrees to the download. */
export function createUnmix({ desktop = globalThis.bloodlineDesktop, onState, separate = separateRecording } = {}) {
  let state = null, starting, active

  function update(value) {
    if (!validState(value)) return
    state = value
    onState?.(value)
    if (value.state === 'ready') active?.ready?.(value)
  }

  async function discover() {
    let value
    try {
      value = await desktop?.ask('unmixState')
      if (!validState(value)) return
      desktop.on('unmix', update)
    } catch {
      // A browser or an older version of the installed program has no such request.
      return
    }
    update(value)
  }

  async function start() {
    starting ??= discover()
    await starting
    return state
  }

  async function stop() {
    if (!active) return
    const { controller } = active
    active = null
    controller.abort()
    // Even if the process has already gone away, no late result may reach the song.
    try { await desktop.ask('unmixStop') } catch {}
  }

  async function work(signal, begin) {
    signal?.throwIfAborted()
    if (!state) throw Error('AI separation requires the installed program.')
    if (active) throw Error('Stem Fission is already busy.')
    const job = active = { controller: new AbortController() }
    const own = job.controller.signal
    const stopped = new Promise((_, reject) => own.addEventListener('abort', () => reject(own.reason), { once: true }))
    const cancel = () => { if (active === job) stop() }
    signal?.addEventListener('abort', cancel, { once: true })
    try {
      return await Promise.race([stopped, begin(job, own)])
    } finally {
      signal?.removeEventListener('abort', cancel)
      if (active === job) active = null
    }
  }

  async function fetch() {
    if (state?.state === 'ready') return state
    return work(null, async (job, signal) => {
      // The request may acknowledge the start long before the final, verified 'ready' event.
      const ready = new Promise(resolve => { job.ready = resolve })
      const answer = await desktop.ask('unmixFetch')
      signal.throwIfAborted()
      update(checked(answer))
      return ready
    })
  }

  async function remove() {
    if (!state) return
    await stop()
    const answer = checked(await desktop.ask('unmixRemove'))
    if (validState(answer)) update(answer)
    else if (state.state !== 'none') update(await desktop.ask('unmixState'))
  }

  function run(sample, { progress, signal } = {}) {
    return work(signal, async (job, own) => {
      if (state.state !== 'ready') throw Error('Download Stem Fission before splitting a recording with AI.')
      async function piece(mel, spectrum) {
        own.throwIfAborted()
        const answer = await desktop.ask('unmixRun', mel, spectrum)
        own.throwIfAborted()
        if (!(checked(answer) instanceof Float32Array)) throw Error('Stem Fission returned no masks.')
        return answer
      }
      const parts = await separate(sample, piece, value => {
        if (active === job && Number.isFinite(value)) progress?.(Math.max(0, Math.min(1, value)))
      }, own)
      own.throwIfAborted()
      const frames = sample.channels[0].length
      if (!Array.isArray(parts) || parts.length !== 4 || !parts.every(p =>
        p?.rate === sample.rate && Array.isArray(p.channels) && [1, 2].includes(p.channels.length) &&
        p.channels.every(c => c instanceof Float32Array && c.length === frames))) {
        throw Error('Stem Fission did not return four complete parts.')
      }
      return parts
    })
  }

  return { start, fetch, stop, remove, run }
}
