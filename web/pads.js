// How boxes with pads number their pads, and the numbers that light them. No state lives here.
//
// From the makers' public documents: Launchpad X, Launchpad S and APC40, both kinds. The others follow from those, or from
// what people report: Launchpad MK2, Mini MK3 and Pro as the X, APC mini mk2 and APC Key 25 mk2 as the APC40 mkII but on
// channel 7, the first APC mini as the first APC40. None of them was tried with a real box.
// https://userguides.novationmusic.com/hc/en-gb/articles/24001475492498-Controlling-the-Launchpad-X-surface
// https://fael-downloads-prod.focusrite.com/customer/prod/s3fs-public/novation/downloads/4700/launchpad-s-prm.pdf
// https://cdn.inmusicbrands.com/akai/attachments/apc40II/APC40Mk2_Communications_Protocol_v1.2.pdf
// https://cdn.inmusicbrands.com/akai/apc40/APC40_Communications_Protocol_rev_1.pdf_1db97c1fdba23bacf47df0f9bf64e913.pdf

// Columns, rows, and how much the number grows from one row to the one above.
const GRIDS = [
  [8, 8, 10], // Launchpad X and later, in Programmer mode
  [8, 8, 8], // APC mini, Push
  [8, 8, -16], // Launchpad S and Mini
  [16, 4, -16], // Fire
  [8, 5, 8], // APC40 mkII
  [8, 4, 8],
  [4, 4, 4], // most boxes with 16 pads
  [4, 2, 4], // most boxes with 8 pads
]

/**
 * The pads between the lowest on the left and the highest on the right, as `{ row, col, channel, number }` with row 0 at
 * the top. Either corner may come first. `null` if no known box numbers its pads like that.
 */
export function padGrid(first, second) {
  return between(first, second) ?? between(second, first)
}

function between(low, high) {
  const pads = []
  if (low.channel !== high.channel) {
    // The first APC40: a channel for each column and a number for each row.
    const cols = high.channel - low.channel + 1
    const rows = Math.abs(high.number - low.number) + 1
    if (cols < 2 || rows > 16) return null
    const up = Math.sign(high.number - low.number)
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) pads.push({ row, col, channel: low.channel + col, number: high.number - up * row })
    }
    return pads
  }
  const grid = GRIDS.find(([cols, rows, step]) => high.number - low.number === (rows - 1) * step + cols - 1)
  if (!grid) return null
  const [cols, rows, step] = grid
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) pads.push({ row, col, channel: low.channel, number: high.number - (cols - 1) + col - row * step })
  }
  return pads
}

/** Four corners of an 8 by 8 grid, starting at bottom left and going right, up and left.
 * Both note number and channel can change by a fixed step along each axis.
 */
export function taughtGrid([base, right, far, top]) {
  const pads = []
  const used = new Set()
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const at = (key) => base[key] + ((right[key] - base[key]) * col + (top[key] - base[key]) * (7 - row)) / 7
      const channel = at('channel')
      const number = at('number')
      if (!Number.isInteger(channel) || !Number.isInteger(number)) return null
      if (row === 0 && col === 7 && (channel !== far.channel || number !== far.number)) return null
      const key = channel * 128 + number
      if (used.has(key)) return null
      used.add(key)
      pads.push({ row, col, channel, number })
    }
  }
  return pads
}

// Approximate the twelve track colours of app/theme.blood on a Launchpad or RGB APC.
const COLOURS = [8, 9, 12, 17, 29, 37, 49, 53, 10, 2, 41, 57]

// The value of a lamp for an empty, filled, waiting, playing or recording cell.
const PALETTE = [0, 45, 13, 21, 5] // off, blue, yellow, green, red
const LAMPS = [
  [/apc ?mini mk2|apc key 25 mk2/, { channel: 6, values: PALETTE }],
  [/launchpad (x|pro|mk2|mini mk3)|\blpx|\blpmini|\blppro|apc40 mk ?(ii|2)/, { values: PALETTE }],
  [/launchpad/, { values: [12, 29, 62, 60, 15] }], // off, dim amber, yellow, green
  [/apc/, { values: [0, 5, 2, 1, 3] }], // off, yellow, blinking green, green
]
const PLAIN = { values: [0, 1, 127, 127, 127] }

/** How the box with this name lights its pads: `values` by state, and a `channel` if it is not that of the pad. */
export const lampsOf = (name) => LAMPS.find(([pattern]) => pattern.test(name.toLowerCase()))?.[1] ?? PLAIN

/** Playing, waiting and recording take precedence over a clip's own colour. */
export function lampValue(look, state, colour) {
  if (state === 1 && look.values === PALETTE && COLOURS[colour] != null) return COLOURS[colour]
  return look.values[state] ?? look.values[0]
}

const bare = (name) => name.toLowerCase().replace(/\b(in|out|input|output)\b/g, '').replace(/\s+/g, ' ').trim()

/** The output of the box that an input belongs to. Two boxes of one kind are told apart by their order. */
export function outputOf(input, inputs, outputs) {
  const same = (ports) => [...ports].filter((port) => port.state !== 'disconnected' && bare(port.name ?? '') === bare(input.name ?? ''))
  return input.name ? (same(outputs)[same(inputs).indexOf(input)] ?? null) : null
}
