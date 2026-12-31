#!/bin/bash
# Run from desktop with npm run setup:linux. The two targets write different files in resources.
set -euo pipefail
umask 022
mkdir -p ../out/linux-icons
for size in 16 24 32 48 64 128 256 512; do
  convert ../web/icons/bloodline-512.png -resize "${size}x${size}" "../out/linux-icons/${size}x${size}.png"
done
test -x ../out/companion-linux/bloodline-companion/BloodlineCompanion
for file in index.html app.wasm engine.wasm; do test -s "../dist/$file"; done

out=../out/desktop
builder=(electron-builder --config builder.linux.json --x64 --publish never)
"${builder[@]}" --linux AppImage
# Both targets write latest-linux.yml. Only the AppImage can replace itself.
mv "$out/latest-linux.yml" "$out/image-update.yml"
"${builder[@]}" --linux deb --prepackaged "$out/linux-unpacked"
mv "$out/image-update.yml" "$out/latest-linux.yml"
