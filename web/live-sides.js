// Engine outlets 0–15 record and 16–17 meter. Each live connection owns its
// taps only until its port closes. Reassign them outside the render callback.
export function liveSides() {
  const used = new Set()
  return (engine, stream, sources) => {
    stream.sides?.close()
    stream.sides = undefined
    if (!sources?.some(Boolean)) return
    const { x, handle } = engine
    const taps = sources.map((source) => {
      if (!source) return
      let number = 18
      while (used.has(number)) number++
      if (number >= 34 || !x.bl_outlet(handle, number, source.track, source.before ? 3 : 4, stream.device ?? 0)) return
      used.add(number)
      return number
    })
    stream.sides = {
      send(port, message, frames) {
        const transfer = [message.data, ...message.moves]
        message.sides = taps.map((number) => {
          if (!number) return
          const data = new ArrayBuffer(8 * frames)
          engine.outlet(number, new Float32Array(data, 0, frames), new Float32Array(data, 4 * frames, frames))
          transfer.push(data)
          return data
        })
        port.postMessage(message, transfer)
      },
      close() {
        for (const number of taps) if (number) {
          x.bl_outlet(handle, number, 0, 0, 0)
          used.delete(number)
        }
      },
    }
  }
}
