// Recording straight into cells of the launcher: the frames of its beginning and end, and what the engine needs so that the
// recording goes on as a loop without a gap. The app says which cells they are (app/cell_take.blood).
//
// The end is a bar line of the song, but the last sound for it arrives later: the input is late, and so is what the player
// heard. So the cell is made shortly before that line from what is there, the engine launches it on the line like any other,
// and the rest is written into the same sample while its beginning plays.

// How long making a cell and getting it to the engine may take, in seconds. Who stops later than this before a line gets
// one more bar or beat.
const LEAD = 0.08
// A recording of a fixed length is made ready earlier, but never more than half a step before its end.
const FIXED_LEAD = 1.5
// What may come after the end: the last notes, and rounding.
const TAIL = 0.1
const RETRY_MS = 5
// Answers to a launch that another try can change: busy, no such cell yet, sound not there yet, song at rest.
const AGAIN = [2, 4, 5, 7]
const START_NAMES = { 1: 'beat', 2: 'bar' }

/**
 * `audio`, `liveTake` and the recorder from `recorder()` are those of the page, `delay()` is the time in seconds from playing
 * a sound to having it recorded. `app` has `request()` with the numbers of `app_cell_take`, `routes()` with the channels of
 * each armed track, `began(joined)`, `loop(ids, seconds)` for the ids of the cells, `done()`, and `accepted(action, id,
 * answer)` for each launch. `importSample(name, sample)` and `again(id, sample)` give the app its waveform, `plan()` sends the
 * song to the engine now, `keep` stores what there is in case the page is lost, and `store(made)` stores the recordings,
 * `[id, sample]` each, with the song.
 */
export function createCellTake({ audio, recorder, delay, liveTake, app, importSample, keepGaps = () => {}, stream, again, plan, stop, keep, store, report, now = () => audio.context().currentTime, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  let take = null
  // Recordings that are not stored yet, for the engine.
  const held = new Map()

  const until = (frame, rate) => wait(Math.max(0, (frame / rate - now()) * 1000))

  async function launch(mine, action, id, grid, deadline = Infinity, at) {
    for (;;) {
      const answer = await audio.launch({ action, id, grid, at })
      if (!answer.code) {
        app.accepted(action, id, answer)
        return answer
      }
      if (!AGAIN.includes(answer.code) || mine.halted || mine.cancelled || now() * mine.rate > deadline) return answer
      await wait(RETRY_MS)
    }
  }

  /** Resolves to the context's `{ frame, latency }` of the first beat, and `beat`, where that is in the song. */
  async function start(mine) {
    const { rest, at, countIn, grid, hands, joined, sounds, tracks } = mine
    if (joined && !sounds) {
      const { frame, latency } = await new Promise((resolve) => (mine.join = resolve))
      return { frame, latency, beat: 0 }
    }
    const adding = hands.filter(({ adds }) => adds)
    const stopping = tracks.concat(hands.filter(({ adds }) => !adds).map(({ track }) => track))
    if (rest && !adding.length) {
      const { frame, latency } = await audio.count(at, countIn)
      if (frame < 0) throw Error('The song could not start, so nothing was recorded.')
      // What the song has on these tracks would sound beside the recording.
      until(frame, mine.rate).then(() => {
        for (const track of stopping) if (take === mine && !mine.ending) launch(mine, 'stop', track, 'now')
      })
      return { frame, latency, beat: at / mine.beat }
    }
    const orders = [...adding.map(({ track, adds }) => ['go', adds, track]), ...stopping.map((id) => ['stop', id, id])]
    // Send Go and Stop together in one block so they cannot land on different bars.
    const cancelWaiting = () => {
      if (!mine.cancelled && !mine.halted) for (const [id, expected] of mine.waiting) audio.launch({ action: 'cancel', id, expected })
      mine.waiting = []
    }
    for (;;) {
      const list = orders.map(([action, id]) => ({ action, id, grid, at }))
      const answers = audio.launchAll
        ? await audio.launchAll(list)
        : await Promise.all(list.map((asked) => audio.launch(asked)))
      const accepted = []
      let retry = false
      let failed = false
      let first = null
      for (let i = 0; i < orders.length; i++) {
        const [action, id, track] = orders[i]
        const answer = answers[i]
        if (!answer.code) {
          accepted.push([action, id, track, answer])
          if (action === 'go') {
            if (!first) first = answer
            else if (answer.frame !== first.frame) failed = true
          }
        } else if (AGAIN.includes(answer.code) && !mine.halted && !mine.cancelled) {
          retry = true
        } else {
          failed = true
        }
      }
      if (!failed && !retry) {
        for (const [action, id, track, answer] of accepted) {
          app.accepted(action, id, answer)
          mine.waiting.push([track, answer.seq])
        }
        return first ?? accepted[0][3]
      }
      for (const [, , track, answer] of accepted) mine.waiting.push([track, answer.seq])
      cancelWaiting()
      if (failed || mine.halted || mine.cancelled) {
        throw Error(mine.cancelled || mine.halted ? '' : 'The launcher could not start the recording. Try again.')
      }
      await wait(RETRY_MS)
    }
  }

  async function begin() {
    if (take) return
    const words = app.request()
    if (!words.length) return
    const [rest, at, countIn, step, fixed, grid, sounds, keys, adds, joined, beat, ...more] = words
    // The tracks that record notes, the cell to which each adds them, or 0, and whether that plays.
    const hands = keys ? [{ track: keys, adds, plays: joined > 0 }] : []
    for (let i = 0; i + 2 < more.length; i += 3) hands.push({ track: more[i], adds: more[i + 1], plays: more[i + 2] > 0 })
    const routes = sounds ? app.routes() : []
    const mine = (take = {
      rest: rest > 0, at, countIn, step, fixed, grid: START_NAMES[grid], sounds, keys, hands, beat,
      onlyAdds: !sounds && hands.length > 0 && hands.every(({ adds }) => adds), joined: hands.length > 0 && hands.every(({ plays }) => plays),
      rate: audio.sampleRate(), tracks: routes.map(({ track }) => track), waiting: [],
      begun: false, ending: false, halted: false, cancelled: false, filled: 0, parts: [], timer: 0,
    })
    try {
      if (sounds && routes.length !== sounds) throw Error('An input of the armed tracks is not there. Choose another one in the Recording panel.')
      let early = []
      const receive = (frame, channels, ...gaps) => {
        if (take !== mine) return
        // Rescue may transfer the buffers, so copy the channels we need first.
        try {
          if (!mine.ending && mine.begun && stream) stage(mine, frame, channels)
        } catch (error) {
          if (error instanceof WebAssembly.RuntimeError) throw error
          discard(mine)
          mine.slow = true
        }
        keep.piece(frame, channels, ...gaps)
      }
      if (sounds) {
        const use = [...new Set(routes.flatMap(({ channels }) => channels))]
        mine.use = routes.map(({ channels }) => channels.map((channel) => use.indexOf(channel)))
        recorder().start(undefined, (...piece) => (early ? early.push(piece) : receive(...piece)), use)
      }
      const started = start(mine)
      // Notes shortly before the first beat count too, so they are heard from now on.
      if (keys) liveTake.begin(started).catch(() => {})
      const { frame, latency, beat: from } = await started
      if (mine.cancelled) return
      mine.from = frame
      mine.latency = latency
      // Where the first beat, as the player heard it, is in the recording.
      mine.played = frame + latency + (sounds ? delay() * mine.rate : 0)
      keep.begin({ rate: mine.rate, played: mine.played, loop: null, at: from * beat, track: keys, ...(sounds && { parts: mine.use }) })
      for (const piece of early) keep.piece(...piece)
      early = null
      if (mine.joined && !sounds) mine.begun = true
      else {
        await until(frame, mine.rate)
        if (mine.cancelled || mine.ending) return
        mine.begun = app.began(false)
      }
      if (fixed && !mine.onlyAdds) {
        await until(frame + (fixed - Math.min(FIXED_LEAD, step / 2)) * mine.rate, mine.rate)
        if (take === mine) await finish()
      }
    } catch (error) {
      fail(mine, error)
    }
  }

  // Leave room ahead so that an open-ended take can stop at any grid line.
  // The engine gets that space while recording. Only the exact window is saved.
  function stage(mine, frame, channels) {
    const { rate, step } = mine
    const end = frame + channels[0].length - Math.round(mine.played)
    if (mine.slow || end < 4 * rate || (mine.fixed && end >= mine.fixed * rate)) return
    const reserve = Math.ceil(Math.max(4, step * 2) * rate)
    const grow = !mine.capacity || end + reserve >= mine.capacity
    if (grow) {
      mine.capacity = Math.max(2 * (mine.capacity || 0), end + 3 * reserve)
      mine.ids ??= []
      const name = `Recording ${new Date().toLocaleTimeString()}`
      mine.parts = mine.use.map((part, i) => {
        let id = mine.ids[i]
        if (!id) {
          id = stream.begin(mine.use.length > 1 ? `${name}, ${i + 1}` : name, rate, part.length, mine.capacity)
          if (!id) throw Error('The project is full.')
          mine.ids.push(id)
        } else if (!stream.resize(id, mine.capacity)) throw Error('The recording is too long.')
        return part.map((_, k) => {
          const next = new Float32Array(mine.capacity)
          if (mine.parts[i]) next.set(mine.parts[i][k])
          return next
        })
      })
    }
    const before = mine.filled
    // The first piece includes earlier sound that arrived during the count-in.
    const chunk = before ? { startTime: frame / rate, channels } : recorder().soFar(Math.round(mine.played))
    mine.filled = fill(mine, chunk)
    for (const [i, id] of mine.ids.entries()) {
      const part = mine.parts[i].map((ch) => ch.subarray(before, mine.filled))
      stream.feed(id, part)
      if (grow) {
        held.set(id, { rate, channels: mine.parts[i] })
        audio.dropSample(id)
        audio.provide(id)
      } else audio.patch(id, before, part)
    }
  }

  function discard(mine) {
    for (const id of mine.ids ?? []) {
      held.delete(id)
      audio.dropSample(id)
      stream.cancel(id)
    }
    mine.ids = null
    mine.parts = []
    mine.filled = 0
  }

  /** Copies what the recorder has into the samples. */
  function fill(mine, { startTime, channels }) {
    const skip = Math.round(mine.played) - Math.round(startTime * mine.rate)
    const from = Math.max(0, skip + mine.filled)
    if (from >= channels[0].length || from - skip >= mine.parts[0][0].length) return mine.filled
    for (const [i, part] of mine.parts.entries()) {
      part.forEach((to, k) => {
        const sound = channels[mine.use[i][k]]
        // Later than the first beat only if the recorder began late.
        to.set(sound.subarray(from, Math.max(from, skip + to.length)), from - skip)
      })
    }
    return Math.max(mine.filled, Math.min(mine.frames ?? mine.capacity, channels[0].length - skip))
  }

  async function finish() {
    const mine = take
    if (!mine || mine.ending) return
    if (!mine.begun) return cancel()
    mine.ending = true
    const { rate, step, from } = mine
    try {
      if (mine.onlyAdds) {
        if (!mine.halted) await wait((mine.latency / rate + TAIL) * 1000)
        return end(mine, [])
      }
      const length = step * rate
      const gone = now() * rate + (mine.halted ? 0 : LEAD * rate) - from
      const whole = mine.fixed ? Math.round(mine.fixed / step) : Infinity
      const steps = Math.max(1, mine.halted || !mine.fixed ? Math.min(whole, Math.ceil(gone / length)) : whole)
      const last = from + steps * length
      mine.frames = Math.ceil(steps * length - 1e-6)
      const made = []
      if (mine.sounds) {
        if (mine.ids && (mine.frames > mine.capacity || mine.frames <= mine.filled)) discard(mine)
        if (mine.ids) {
          mine.parts = mine.parts.map((part) => part.map((ch) => ch.subarray(0, mine.frames)))
          for (const [i, id] of mine.ids.entries()) {
            if (!stream.resize(id, mine.frames)) throw Error('The recording was interrupted.')
            // The end will be patched when the input latency has passed.
            stream.feed(id, mine.parts[i].map((ch) => ch.subarray(mine.filled)))
            const sample = { rate, channels: mine.parts[i] }
            held.set(id, sample)
            made.push([id, sample])
          }
        } else {
          mine.parts = mine.use.map((part) => part.map(() => new Float32Array(mine.frames)))
          mine.filled = fill(mine, recorder().soFar())
          const name = `Recording ${new Date().toLocaleTimeString()}`
          for (const [i, channels] of mine.parts.entries()) {
            const sample = { rate, channels }
            const id = await importSample(mine.parts.length > 1 ? `${name}, ${i + 1}` : name, sample)
            held.set(id, sample)
            made.push([id, sample])
          }
        }
      }
      const cells = app.loop(made.map(([id]) => id), steps * step)
      if (!mine.halted && cells.length) {
        plan()
        const answers = await Promise.all(cells.map((id) => launch(mine, 'go', id, mine.grid, last + length)))
        if (!mine.halted && answers.some(({ code }) => code)) report('The recording is in its cell, but it could not go on playing by itself. Press Go.')
      }
      if (mine.sounds) {
        // Later than now, or at once if the song has stopped.
        const recording = await recorder().stop(mine.halted ? undefined : (mine.played + mine.frames + TAIL * rate) / rate)
        const before = mine.filled
        fill(mine, recording)
        for (const [id, sample] of made) {
          audio.patch(id, before, sample.channels.map((channel) => channel.subarray(before)))
          again(id, sample)
        }
        // Keep only the part that the launcher copied after the count-in and latency.
        const skip = Math.round(mine.played) - Math.round(recording.startTime * rate)
        const gaps = (recording.gaps ?? []).flatMap(({ at, frames }) => {
          const start = Math.max(0, at - skip)
          const count = Math.min(mine.frames, at + frames - skip) - start
          return count > 0 ? [{ at: start, frames: count }] : []
        })
        if (gaps.length) keepGaps(made.map(([id]) => id), { rate, gaps })
      } else if (!mine.halted) await until(last + mine.latency + TAIL * rate, rate)
      await end(mine, made)
    } catch (error) {
      fail(mine, error)
    }
  }

  async function end(mine, made) {
    if (take !== mine) return
    take = null
    if (mine.keys) liveTake.end()
    app.done()
    await store(made)
    for (const [id] of made) held.delete(id)
  }

  function fail(mine, error) {
    if (error instanceof WebAssembly.RuntimeError) throw error
    if (take !== mine) return
    take = null
    if (mine.ids) discard(mine)
    if (mine.keys) liveTake.end()
    if (mine.sounds) recorder()?.stop().catch(() => {})
    app.done()
    if (error.message) report(error.message)
  }

  /** Takes back a recording that has not begun, or ends one that only adds notes. */
  async function cancel() {
    const mine = take
    if (!mine) return
    if (mine.begun) return finish()
    mine.cancelled = true
    take = null
    if (mine.keys) liveTake.end()
    if (mine.sounds) recorder()?.stop().catch(() => {})
    if (mine.rest) stop()
    else for (const [id, expected] of mine.waiting) audio.launch({ action: 'cancel', id, expected })
    keep.end()
    app.done()
  }

  return {
    begin,
    finish,
    cancel,

    /** The song has stopped. What was recorded stays, up to the next possible end, and nothing is launched. */
    halt() {
      if (!take) return
      take.halted = true
      if (!take.begun) cancel()
      else if (!take.ending) finish()
      else if (take.sounds) recorder()?.stop().catch(() => {})
    },

    /** Hears each report of the engine after the app has got it. */
    heard(state) {
      if (!take?.join || take.begun) return
      const { join } = take
      take.join = null
      take.begun = app.began(true)
      // The cell is as far as the engine makes sound, which is heard later by the delay of the effects.
      join({ frame: state.time * take.rate, latency: (state.made - state.position) * take.rate })
    },

    active: () => !!take,

    /** The sound of a recording that is not in the store yet. */
    sample: (id) => held.get(id),
  }
}
