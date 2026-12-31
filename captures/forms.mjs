// Calculates what made-up captures of every form that captures/ reads must give, from the formulas of the networks and with numbers of
// 64 bits. It shares nothing with net.blood, read.blood or tools/capture_answers.mjs.
// `node captures/forms.mjs` writes the captures and their answers to captures/forms_tests.blood.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const FRAMES = 320
const EVERY = 29

/** Made-up numbers from -reach to reach, in hundredths. The test makes the same ones from the same seed. */
function maker(seed, reach) {
  let x = seed
  return () => {
    x = (x * 16807) % 2147483647
    return ((x % (2 * reach + 1)) - reach) / 100
  }
}

const list = (length, make) => Array.from({ length }, (_, i) => make(i))
const total = (values) => values.reduce((a, b) => a + b, 0)
const plus = (a, b) => a.map((row, t) => row.map((v, c) => v + b[t][c]))
const sigmoid = (v) => 1 / (1 + Math.exp(-v))
const CURVES = {
  Tanh: Math.tanh,
  Sigmoid: sigmoid,
  ReLU: (v) => Math.max(v, 0),
  Hardtanh: (v) => Math.min(Math.max(v, -1), 1),
  LeakyReLU: (v, { negative_slope = 0.01 }) => (v < 0 ? negative_slope * v : v),
}
const FILMS = ['conv_pre_film', 'conv_post_film', 'input_mixin_pre_film', 'input_mixin_post_film', 'activation_pre_film',
  'activation_post_film', 'layer1x1_post_film', 'head1x1_post_film']

/** y[t][o] = constant[o] + sum over i and k of w[o][i][k] * x[t - (length - 1 - k) * apart][i], where i is in the group of o. */
function filter(take, inputs, outputs, { length = 1, apart = 1, constant = true, groups = 1 } = {}) {
  const [from, to] = [inputs / groups, outputs / groups]
  const w = list(outputs, () => list(from, () => list(length, take)))
  const add = list(outputs, () => (constant ? take() : 0))
  return (x) => x.map((_, t) => w.map((row, o) => add[o] + total(row.flatMap((places, i) => places.map((v, k) => {
    const then = x[t - (length - 1 - k) * apart]
    return then ? v * then[Math.floor(o / to) * from + i] : 0
  })))))
}

const each = (value, i) => (Array.isArray(value) ? value[i] : value)

/** One layer: what goes on to the next one, and what goes to the head. */
function layer(part, i, take, sound) {
  const { channels, bottleneck: middle = channels } = part
  const gated = part.gated ?? each(part.gating_mode, i) === 'gated'
  const wide = gated ? 2 * middle : middle
  const curve = each(part.activation, i)
  const bend = CURVES[curve.type ?? curve]
  const main = filter(take, channels, wide, { length: part.kernel_size ?? each(part.kernel_sizes, i), apart: part.dilations[i], groups: part.groups_input })
  const mixer = filter(take, 1, wide, { constant: false })
  const next = part.layer1x1?.active === false ? null : filter(take, middle, channels, { groups: part.layer1x1?.groups })
  const out = part.head1x1?.active ? filter(take, middle, part.head1x1.out_channels, { groups: part.head1x1.groups }) : null
  const sizes = [channels, wide, 1, wide, wide, middle, channels, part.head1x1?.out_channels]
  const film = FILMS.map((name, k) => {
    if (!part[name]?.active) return (x) => x
    const { shift } = part[name]
    const steer = filter(take, 1, shift ? 2 * sizes[k] : sizes[k])(sound)
    return (x) => x.map((row, t) => row.map((v, c) => v * steer[t][c] + (shift ? steer[t][sizes[k] + c] : 0)))
  })
  return (x) => {
    const z = film[4](plus(film[1](main(film[0](x))), film[3](mixer(film[2](sound)))))
    const y = film[5](z.map((row) => list(middle, (c) => bend(row[c], curve) * (gated ? sigmoid(row[middle + c]) : 1))))
    // Without `layer1x1` the layer passes on what it got, and only the head hears it.
    return [next ? plus(x, film[6](next(y))) : x, out ? film[7](out(y)) : y]
  }
}

function wavenet({ layers: parts }, take, input) {
  // So many frames of silence come first that no filter reaches back to before them.
  const quiet = total(parts.flatMap((p) => [p.head?.kernel_size ?? 1, ...p.dilations.map((apart, i) => apart * (p.kernel_size ?? each(p.kernel_sizes, i)))]))
  const sound = [...Array(quiet).fill(0), ...input].map((v) => [v])
  let [x, head] = [sound, null]
  for (const part of parts) {
    x = filter(take, part.input_size, part.channels, { constant: false })(x)
    for (const i of part.dilations.keys()) {
      const [on, out] = layer(part, i, take, sound)(x)
      x = on
      head = head ? plus(head, out) : out
    }
    const { out_channels, kernel_size, bias } = part.head ?? { out_channels: part.head_size, kernel_size: 1, bias: part.head_bias }
    head = filter(take, head[0].length, out_channels, { length: kernel_size, constant: bias })(head)
  }
  const scale = take()
  return head.slice(quiet).map(([v]) => v * scale)
}

function lstm({ hidden_size: size, num_layers: count }, take, input) {
  const cells = list(count, (n) => {
    const w = list(4 * size, () => list((n ? size : 1) + size, take))
    return { w, add: list(4 * size, take), h: list(size, take), c: list(size, take) }
  })
  const w = list(size, take), add = take()
  return input.map((v) => {
    let x = [v]
    for (const cell of cells) {
      const from = [...x, ...cell.h]
      const z = cell.w.map((row, r) => cell.add[r] + total(row.map((a, k) => a * from[k])))
      cell.c = cell.c.map((c, k) => sigmoid(z[size + k]) * c + sigmoid(z[k]) * Math.tanh(z[2 * size + k]))
      cell.h = cell.c.map((c, k) => sigmoid(z[3 * size + k]) * Math.tanh(c))
      x = cell.h
    }
    return add + total(w.map((a, k) => a * x[k]))
  })
}

// Ways of writing it: `head_size` and `gated` in the older files, `head`, `kernel_sizes` and `gating_mode` in the newer ones.
const old = (more) => ({ condition_size: 1, kernel_size: 3, activation: 'Tanh', gated: false, head_bias: false, ...more })
const part = (more) => ({ condition_size: 1, activation: 'Tanh', gating_mode: 'none', ...more })
const three = (active) => [
  part({ input_size: 1, channels: 3, kernel_sizes: [2, 3, 2], dilations: [1, 2, 5], head: { out_channels: 3, kernel_size: 1, bias: false }, layer1x1: { active, groups: 1 } }),
  part({ input_size: 3, channels: 3, kernel_sizes: [2], dilations: [3], head: { out_channels: 1, kernel_size: 1, bias: true }, layer1x1: { active, groups: 1 } }),
]
const film = Object.fromEntries(FILMS.map((name, k) => [name, { active: true, shift: k % 2 === 0, groups: 1 }]))
const forms = {
  'older names': [old({ input_size: 1, channels: 5, head_size: 2, dilations: [1, 2, 64], activation: 'ReLU' }), old({ input_size: 5, channels: 2, head_size: 1, dilations: [4], head_bias: true })],
  'older names with gates': [old({ input_size: 1, channels: 6, head_size: 1, dilations: [1, 9], gated: true })],
  'three layers with layer1x1': three(true),
  'three layers without layer1x1': three(false),
  'three layers without layer1x1, with gates and head1x1': [
    part({ input_size: 1, channels: 5, kernel_sizes: [3, 2, 2], dilations: [1, 4, 2], gating_mode: ['gated', 'none', 'gated'], head: { out_channels: 2, kernel_size: 1, bias: true }, layer1x1: { active: false, groups: 1 }, head1x1: { active: true, out_channels: 2, groups: 1 } }),
    part({ input_size: 5, channels: 2, kernel_sizes: [2, 2], dilations: [1, 2], head: { out_channels: 1, kernel_size: 3, bias: true } }),
  ],
  'a curve for each layer': [part({ input_size: 1, channels: 4, kernel_sizes: [2, 2, 2, 2, 2], dilations: [1, 2, 3, 4, 5], activation: [{ type: 'LeakyReLU', negative_slope: 0.2 }, 'Hardtanh', 'Sigmoid', 'ReLU', { type: 'Tanh' }], head: { out_channels: 1, kernel_size: 16, bias: true } })],
  'groups everywhere': [part({ input_size: 1, channels: 6, bottleneck: 4, kernel_sizes: [3, 2], dilations: [2, 1], gating_mode: ['none', 'gated'], groups_input: 2, layer1x1: { active: true, groups: 2 }, head1x1: { active: true, out_channels: 8, groups: 4 }, head: { out_channels: 1, kernel_size: 2, bias: true } })],
  'FiLM everywhere': [part({ input_size: 1, channels: 3, bottleneck: 5, kernel_sizes: [2, 2, 2], dilations: [1, 2, 4], gating_mode: ['gated', 'none', 'gated'], head1x1: { active: true, out_channels: 2, groups: 1 }, head: { out_channels: 1, kernel_size: 1, bias: false }, ...film })],
  'LSTM': { input_size: 1, hidden_size: 5, num_layers: 3 },
}

let seed = 1008
const rows = Object.entries(forms).map(([name, form]) => {
  const kind = Array.isArray(form) ? 'WaveNet' : 'LSTM'
  const config = kind === 'LSTM' ? form : { layers: form, head: null }
  const make = maker(++seed, 60)
  let count = 0
  const take = () => { count++; return make() }
  const answer = (kind === 'LSTM' ? lstm : wavenet)(config, take, list(FRAMES, maker(827, 90)))
  const shown = answer.filter((_, t) => t % EVERY === 0).map((v) => v.toFixed(7))
  const text = JSON.stringify(config).replaceAll('\\', '\\\\').replaceAll('"', '\\"')
  return `    Form { name: "${name}", kind: "${kind}", seed: ${seed}, weights: ${count}, config: "${text}"\n        answer: [${shown.join(', ')}] }`
})
writeFileSync(fileURLToPath(new URL('forms_tests.blood', import.meta.url)), `/// Written by \`node captures/forms.mjs\`: made-up captures and every ${EVERY}th of the ${FRAMES} samples that they must give.
namespace captures;

priv struct Form { name: str, kind: str, seed: u64, weights: u64, config: str, answer: [f32; ${Math.ceil(FRAMES / EVERY)}] }

priv const FORMS: [Form; ${rows.length}] = [
${rows.join('\n')}
]
`)
