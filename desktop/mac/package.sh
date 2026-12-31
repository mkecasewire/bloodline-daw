#!/bin/zsh
# Builds the companion that lies inside and packs Bloodline for macOS, for Apple and Intel processors. Publishes nothing.
# Build the site and run `npm ci` in desktop/ first. Usage: desktop/mac/package.sh     The result is in out/desktop/.
set -eu
here=${0:A:h}
root=${here:h:h}
out=$root/out/desktop-mac
inner="$out/Bloodline Companion.app"

$root/companion/packaging/mac/package.sh
rm -rf $out
mkdir -p $out
ditto "$root/out/companion-mac/Bloodline Companion.app" $inner
# This copy has a name of its own and no address, or macOS could start it when the website asks for the separate companion.
# That breaks its signature. electron-builder signs it again together with the rest.
plutil -replace CFBundleIdentifier -string io.github.mkecasewire.bloodline.companion $inner/Contents/Info.plist
plutil -remove CFBundleURLTypes $inner/Contents/Info.plist
node $here/icon.mjs $out/icon.png

cd $root/desktop
# electron-builder signs nothing while it runs for a pull request, to protect the keys of a maker. There are none here: the
# signature is the one without a name, and without it the program does not start.
CSC_FOR_PULL_REQUEST=true npx --no-install electron-builder --config builder.mac.json --mac dmg --universal --publish never
