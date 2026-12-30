// Which channels of the input are heard through which tracks, on the audio thread. See "Hearing the input" in
// docs/architecture.md.

export class HeardInputs {
  // Each has a number in the engine. One that was turned off stays until it has faded out.
  #all = []

  constructor(engine) {
    this.engine = engine
  }

  /** Hears exactly these from now on: `{ track, left, right }` with channels counted from 0. What stays goes on without a break. */
  set(wanted) {
    const { x, handle } = this.engine
    const same = (one) => ({ track, left, right }) => one.track === track && one.left === left && one.right === right
    for (const one of this.#all) {
      if (!one.on || wanted.some(same(one))) continue
      one.on = false
      x.bl_hear(handle, one.number, 0)
    }
    for (const one of wanted) {
      if (this.#all.some((other) => other.on && same(one)(other))) continue
      let number = 0
      while (this.#all.some((other) => other.number === number)) number++
      if (x.bl_hear(handle, number, one.track)) this.#all.push({ ...one, number, on: true })
    }
  }

  /** Whether any is on. */
  get on() {
    return this.#all.some((one) => one.on)
  }

  /** Gives the engine the channels of the block that comes next. */
  give(input) {
    // Without channels, nothing is connected or the input has gone, and silence follows.
    if (!input?.length || !this.#all.length) return
    let faded = false
    for (const one of this.#all) {
      const left = input[one.left]
      const taken = !!left && this.engine.hear(one.number, left, input[one.right] ?? left)
      if (!taken && !one.on) faded = one.faded = true
    }
    if (faded) this.#all = this.#all.filter((one) => !one.faded)
  }
}
