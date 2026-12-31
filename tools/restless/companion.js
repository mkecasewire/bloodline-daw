// A made-up companion that runs in the page's companion worker in place of the socket. Its plugins are an effect with a second
// input and an instrument with two outputs. The protocol is in docs/design/companion.md.
(() => {
  const HEAD = 48
  const [AUDIO, STATE, SIDE_AUDIO, PAIR_AUDIO] = [1, 2, 5, 6]
  const KEY = 'ab'.repeat(32)
  const PLUGINS = [
    { id: '0123456789ABCDEF0123456789ABCD01', name: 'Made-up Gain', vendor: 'Robot', version: '1.0', instrument: false, kind: 'Fx|Dynamics' },
    { id: '0123456789ABCDEF0123456789ABCD02', name: 'Made-up Tone', vendor: 'Robot', version: '1.0', instrument: true, kind: 'Instrument|Synth' },
  ]
  const SETTINGS = ['Level', 'Colour', 'Width']
  const sockets = new Set()
  let runs = false

  class Socket {
    constructor() {
      this.readyState = 0
      this.plugins = new Map()
      this.last = 0
      setTimeout(() => {
        if (!runs) return this.close()
        this.readyState = 1
        sockets.add(this)
        this.onopen?.()
      }, 5)
    }

    close() {
      if (this.readyState === 3) return
      this.readyState = 3
      sockets.delete(this)
      setTimeout(() => this.onclose?.(), 0)
    }

    /** Answers in order, as a real one does. */
    tell(data) {
      setTimeout(() => this.readyState === 1 && this.onmessage?.({ data }), 1)
    }

    event(message) {
      this.tell(JSON.stringify(message))
    }

    send(data) {
      if (this.readyState !== 1) return
      if (typeof data !== 'string') return this.frame(data)
      const [re, word, ...args] = data.split(' ')
      try {
        const answer = this.answer(word, args, Number(re))
        if (answer) this.event({ re: Number(re), ...answer })
      } catch (error) {
        this.event({ re: Number(re), error: error.message })
      }
    }

    plugin(number) {
      const plugin = this.plugins.get(Number(number))
      if (!plugin) throw Error('There is no such plugin.')
      return plugin
    }

    /** Nothing if a binary answer went out already. */
    answer(word, args, re) {
      switch (word) {
        case 'hello':
          return { version: 1, notes: true, settings: true, wheels: true, hands: true, sides: true, paired: args[0] === KEY }
        case 'pair': return {}
        case 'code': return { key: KEY }
        case 'list': return { scanning: false, plugins: PLUGINS, failed: [] }
        case 'scan': return {}
        case 'open': {
          const kind = PLUGINS.find(({ id }) => id === args[0])
          if (!kind) throw Error('This plugin is not on this computer.')
          this.plugins.set(++this.last, { kind, values: [0.5, 0.5, 0.5], count: 0 })
          return { plugin: this.last, name: kind.name, vendor: kind.vendor, version: kind.version, latency: kind.instrument ? 0 : 64, side: !kind.instrument, outputs: kind.instrument ? ['Main', 'Second'] : undefined, parameters: SETTINGS.length, window: true }
        }
        case 'show': case 'hide': case 'reset': case 'listen': this.plugin(args[0]); return {}
        case 'close': this.plugins.delete(Number(args[0])); return {}
        case 'cancel': return {}
        case 'settings': { const { values } = this.plugin(args[0]); return { settings: SETTINGS.map((name, id) => ({ id, name, value: values[id] })) } }
        case 'text': return { texts: args.slice(2).map((value) => `${Math.round(value * 100)} %`) }
        case 'follow': return {}
        case 'state': {
          const bytes = new TextEncoder().encode(JSON.stringify(this.plugin(args[0]).values))
          const answer = new DataView(new ArrayBuffer(HEAD + bytes.length))
          answer.setUint32(0, STATE, true)
          answer.setUint32(4, re, true)
          answer.setUint32(8, Number(args[0]), true)
          new Uint8Array(answer.buffer, HEAD).set(bytes)
          this.tell(answer.buffer)
          return
        }
        default: throw Error('The made-up companion does not know this.')
      }
    }

    frame(data) {
      const head = new DataView(data)
      const [kind, re, number, frames] = [0, 4, 8, 12].map((at) => head.getUint32(at, true))
      const plugin = this.plugins.get(number)
      if (!plugin) return this.event({ re, error: 'There is no such plugin.' })
      if (![AUDIO, SIDE_AUDIO, PAIR_AUDIO].includes(kind)) {
        // Settings that another plugin wrote are refused in words, as by a real one.
        try {
          const values = JSON.parse(new TextDecoder().decode(new Uint8Array(data, HEAD)))
          if (values.length !== SETTINGS.length) throw Error()
          plugin.values = values
          return this.event({ re })
        } catch {
          return this.event({ re, error: 'The plugin does not accept these settings.' })
        }
      }
      const pairs = kind === PAIR_AUDIO ? 2 : 1
      const answer = new ArrayBuffer(HEAD + frames * 8 * pairs)
      new Uint8Array(answer).set(new Uint8Array(data, 0, HEAD))
      const view = new DataView(answer)
      view.setUint32(40, plugin.count, true)
      view.setUint32(44, pairs > 1 ? pairs : 0, true)
      const sound = new Float32Array(answer, HEAD)
      const gain = plugin.values[0]
      if (plugin.kind.instrument) {
        // A tone while any key is down.
        const notes = head.getUint32(44, true)
        const inputs = kind === SIDE_AUDIO ? 4 : 2
        const presses = Array.from({ length: notes }, (_, i) => HEAD + frames * 4 * inputs + i * 16).map((at) => [head.getUint32(at, true), head.getUint32(at + 4, true), head.getFloat32(at + 8, true)])
        const held = (plugin.held ??= new Set())
        for (let i = 0, next = 0; i < frames; i++) {
          for (; next < presses.length && presses[next][0] <= i; next++) presses[next][2] ? held.add(presses[next][1]) : held.delete(presses[next][1])
          if (held.size) for (let side = 0; side < pairs * 2; side++) sound[side * frames + i] = 0.2 * gain * Math.sin(i * 0.05)
        }
      } else {
        const given = new Float32Array(data, HEAD, frames * 2)
        for (let i = 0; i < given.length; i++) sound[i] = given[i] * gain
      }
      this.tell(answer)
    }
  }

  const own = {
    on() { runs = true },
    off() {
      runs = false
      for (const socket of [...sockets]) socket.close()
    },
    /** A hand turns a knob in the window of every plugin. */
    turn(value) {
      for (const socket of sockets) for (const [plugin, state] of socket.plugins) {
        socket.event({ event: 'touch', plugin, setting: 0, value: state.values[0] })
        state.values = [value, ...state.values.slice(1)]
        socket.event({ event: 'edit', plugin, count: ++state.count, setting: 0, value })
        socket.event({ event: 'release', plugin, setting: 0, value })
      }
    },
    /** Every plugin crashes. */
    crash() {
      for (const socket of sockets) for (const plugin of [...socket.plugins.keys()]) {
        socket.plugins.delete(plugin)
        socket.event({ event: 'gone', plugin })
      }
    },
  }
  // Before the worker's own handler, which must not see these.
  addEventListener('message', (event) => {
    if (!event.data?.robot) return
    event.stopImmediatePropagation()
    own[event.data.robot](event.data.value)
  })
  globalThis.WebSocket = Socket
})()
