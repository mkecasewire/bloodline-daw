# Pictures for the windows of the instruments

The knobs in `web/art/` are pictures of small three-dimensional models. [Bloodshot](https://github.com/anomalyco/bloodshot)
(MIT) renders them here, once, and the app only copies them, so they cost next to nothing while the song plays. A strip has 64
pictures below each other, from the lowest value to the highest. The light stays where it is while the knob turns.

The scenes are ours, so the pictures are too. Do not model a product that exists, and take no logo or name.

## Set up, on Ubuntu 24.04 (about five minutes)

Bloodshot brings its own Blood (0.0.23) in its folder `.toolchain`. It does not touch the 0.0.30 that Bloodline needs.

```sh
sudo apt-get update && sudo apt-get install -y clang-19 lld-19 glslc ffmpeg unzip pkg-config mesa-vulkan-drivers libvulkan-dev \
  libavcodec-dev libavformat-dev libavutil-dev libavfilter-dev libswscale-dev libswresample-dev \
  libwayland-dev libxcb1-dev libxkbcommon-dev libfontconfig-dev libharfbuzz-dev libfreetype-dev libfribidi-dev libicu-dev \
  libglu1-mesa-dev libcairo2-dev libpng-dev zlib1g-dev
git clone https://github.com/anomalyco/bloodshot ~/bloodshot
git -C ~/bloodshot checkout 6429ad0bf40e5f36ea7e511bc113db1738f3a103
curl -fL -o /tmp/wgpu.zip https://github.com/gfx-rs/wgpu-native/releases/download/v29.0.1.1/wgpu-linux-x86_64-release.zip
mkdir -p ~/.local/opt/wgpu-29 && unzip -q /tmp/wgpu.zip -d ~/.local/opt/wgpu-29
export PATH=/usr/lib/llvm-19/bin:$PATH
(cd ~/bloodshot && ./scripts/bloodshot setup)
```

Clang 18 is too old for it (`#embed`). Without a graphics card it renders on the processor: about half a second for a knob of 160 pixels.

## Make a strip

```sh
node art/strip.mjs ~/bloodshot knobs knob-metal 64 160 --set look=1
```

Add `--whole` and a size such as `900x500` for a case or another picture that is not round.

It renders `art/knobs.blood`, cuts the pictures out round, and writes `web/art/knob-metal-64.webp`. The number says how many
pictures it has. Then `picture_knob(…, "knob-metal-64", …)` in a face uses it. Look at the strip before you commit it, and keep it below 200 KB. All pictures together may have 1 MiB, and that is nearly used up. New ones begin with `face-` and the name of the instrument, such as `face-minnow-case-1.webp`: each instrument has 250 KB of its own for them. About the size: large ones have WebP quality 44 with lossless transparency (`-alpha_q 100`), which is much smaller than a rounded one.
A strip is drawn at 40 to 80 pixels, so 160 is sharp on any screen.

## What is there

All of it is finished, so a face can use it without Bloodshot. Sizes are those of one picture in the file.

| Name | Pictures | Size | Scene |
|---|---|---|---|
| `knob-black-64`, `knob-metal-64`, `knob-cream-64` | lowest to highest | 160 × 160 | `knobs`, look 0, 1, 2 |
| `knob-brass-64` | the same, for small knobs | 112 × 112 | `knobs`, look 3 |
| `fader-black-1`, `fader-metal-1`, `fader-cream-1` | the cap; the face draws the slot | 160 × 256 | `parts`, part 0, 1, 2 |
| `switch-rocker-2` | off, on | 160 × 256 | `parts`, part 3 |
| `button-lamp-2` | dark, lit | 256 × 160 | `parts`, part 4 |
| `lamp-4`, `jewel-4` | dark, red, amber, green | 160 × 160 | `parts`, part 5, 6 |
| `case-steel-1`, `case-walnut-1`, `case-hammered-1`, `case-felt-1` | a tile that repeats without a seam | 256 × 256 | `node art/tiles.mjs`, calculated, not rendered |

`picture(v, "lamp-4", 2, x, y, 24.0, 24.0)` paints an amber lamp. For a case, paint its tile side by side before everything else.
Pictures lie above rectangles and lines, so draw a curve on glass in a part of the face that has no tile under it.

## The pictures of the Piano

`art/piano.blood` has them all; `part` chooses one. `app/face_piano.blood` repeats the places of the strings, the keys and the lid, so change both together.

```sh
node art/strip.mjs ~/bloodshot piano piano-grand 5 1376x400 --whole --set part=0
node art/strip.mjs ~/bloodshot piano piano-keys 1 1376x112 --whole --set part=1
node art/strip.mjs ~/bloodshot piano piano-white 1 48x214 --whole --set part=2
node art/strip.mjs ~/bloodshot piano piano-black 1 40x188 --whole --set part=3
node art/strip.mjs ~/bloodshot piano piano-ebony 1 40x188 --whole --set part=4
```

## The parts of the keyboards

`art/keys.blood` has the wood, chrome, felt, drawbars, turning speaker and bellows of the Organ, the Electric piano and the
Accordion. `piece` chooses one. A turning or moving part is a strip, the rest is one picture. Their knobs and switches are
`knob-cream-64` and `switch-rocker-2` from the list above.

```sh
node art/strip.mjs ~/bloodshot keys keys-rail 1 1800x68 --whole --set piece=0
node art/strip.mjs ~/bloodshot keys keys-cheek 1 56x1040 --whole --set piece=1
node art/strip.mjs ~/bloodshot keys keys-cap 3 72x48 --whole --set piece=2
node art/strip.mjs ~/bloodshot keys keys-rod 1 36x400 --whole --set piece=3
node art/strip.mjs ~/bloodshot keys keys-speaker 1 240 --whole --set piece=4
node art/strip.mjs ~/bloodshot keys keys-chrome 1 1640x62 --whole --set piece=6
node art/strip.mjs ~/bloodshot keys keys-bellows 12 560x210 --whole --set piece=7
node art/strip.mjs ~/bloodshot keys keys-felt 1 1640x26 --whole --set piece=8
node art/strip.mjs ~/bloodshot keys keys-horn 24 200 --set piece=9
```

## Woodwinds

Run `node art/bs-woodwinds.mjs` with Chromium installed. It draws eight original bodies with Canvas shapes and writes
`web/art/bs-woodwinds-body-8.webp` in catalog order. Each frame is 1440 × 366 pixels. The 960 × 244 drawing coordinates
match the holes and mouthpieces in `app/face_bs_woodwinds.blood`, which draws the moving parts separately.

## Bowed strings and objects

Run `python3 art/bs-bowed.py` with CairoSVG and Pillow installed. The scene uses original vector shapes.
The eight frames of `bs-bowed-stage-8` are in instrument order at 1480 × 560. The separate `bs-bowed-stick-1`
and `bs-bowed-chair-1` let the window move the bow and spread the players without redrawing the bodies.

## Nine drum kits

Run `node art/bs-drums.mjs` with ffmpeg and its librsvg decoder. The four views from the stool and the hit ring are drawn from shapes once. The centres and radii in the scene match `BS_SKINS` in `app/face_bs_drums.blood`.
