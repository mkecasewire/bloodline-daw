// This allowlist is shipped with the host. Neither a project nor a worker message can add entries.
const version = '2c72eaf9eac5fc0dca1919d65d606da907832618'

function effect(id, name, author, bytes, sha256, imports, controls) {
  const settings = controls.map(([name, min, max, value, unit = ''], index) =>
    ({ name, index, min, max, default: value, unit }))
  return { id, name, author, licence: 'MIT', version, bytes, sha256, imports, settings, tail: 0 }
}

export const collection = [
  effect('tremolo', 'Tremolo', 'Ben Sergentanis', 1392,
    '1d86e19556dffa3d18f96b35edc2338fed3b938eddcb667b0aa19660a2685632', ['sinf', 'fabsf', 'floorf'],
    [['Rate', 0.1, 15, 4, 'Hz'], ['Depth', 0, 1, 0.6], ['Shape', 0, 1, 0]]),
  effect('autowah', 'Auto-wah', 'Ben Sergentanis and Paul Batchelor', 958,
    'cca7559dba35d2652180cbf308abb3cac700dc0dafb69b37d120a1f85e80121a', ['expf', 'fabs', 'fmaxf', 'fminf', 'powf', 'cosf'],
    [['Wah', 0, 1, 0.7], ['Wet', 0, 100, 100, '%'], ['Level', 0, 1, 0.1]]),
  effect('soap', 'Band isolate / reject', 'Brian Tice and Tom Erbe', 560,
    '4948b0638febe635823921097affa503a8b747be69038e03a80496616831046c', ['cos', 'tan'],
    [['Centre', 80, 8000, 900, 'Hz'], ['Bandwidth', 20, 2000, 120, 'Hz'], ['Output', 0, 1, 0]]),
  effect('resonator', 'Modal resonator', 'Emilie Gillet and Ben Sergentanis', 2203,
    '16e53f91fa6b183632f55b655e2881aa4cd18885dc15b0710b717ddf3e4212a6', ['cos', 'powf'],
    [['Pitch', 55, 880, 220, 'Hz'], ['Structure', 0, 1, 0.4], ['Brightness', 0, 1, 0.55], ['Damping', 0, 1, 0.3]]),
  effect('dcblock', 'DC removal', 'Electrosmith, Corp.', 461,
    'd600a64dff0aff0d2bfba699196263f53d938ad751cdbb4cb2dec3420755293e', [], []),
]
