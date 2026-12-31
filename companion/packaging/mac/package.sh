#!/bin/zsh
# Builds "Bloodline Companion.app" for Apple and Intel processors, signs it for no maker in particular, and packs it.
# Usage: companion/packaging/mac/package.sh [more words for cmake]     The result is in out/companion-mac/.
set -eu
here=${0:A:h}
root=${here:h:h:h}
out=$root/out/companion-mac
app="$out/Bloodline Companion.app"

cmake -S $root/companion -B $out/build -DCMAKE_OSX_ARCHITECTURES="arm64;x86_64" -DCMAKE_OSX_DEPLOYMENT_TARGET=11.0 -DTEST_PLUGIN=OFF "$@"
cmake --build $out/build --parallel
rm -rf $app
ditto "$out/build/Bloodline Companion.app" $app

resources=$app/Contents/Resources
icons=$out/build/companion.iconset
mkdir -p $resources $icons
for size in 16 32 128 256 512; do
  sips -z $size $size $root/web/icons/bloodline-512.png --out $icons/icon_${size}x$size.png >/dev/null
  # There is no picture for 512 points on a sharp screen: that would have to be twice as large as ours.
  (( size == 512 )) || sips -z $((2 * size)) $((2 * size)) $root/web/icons/bloodline-512.png --out $icons/icon_${size}x$size@2x.png >/dev/null
done
iconutil -c icns $icons -o $resources/companion.icns
plutil -insert CFBundleIconFile -string companion $app/Contents/Info.plist
cp $root/LICENSE $resources/LICENSE.txt
cp $root/companion/LICENSE-vst3sdk.txt $root/companion/LICENSE-clap.txt $resources/

# "-" is a signature without a name. Files that Finder has marked cannot be signed.
xattr -cr $app
codesign --force --options runtime --entitlements $here/entitlements.plist --sign - $app
codesign --verify --strict $app

version=$(plutil -extract CFBundleShortVersionString raw $app/Contents/Info.plist)
zip=$out/Bloodline-Companion-$version-mac.zip
rm -f $zip
ditto -c -k --keepParent $app $zip
echo "$zip"
shasum -a 256 $zip
