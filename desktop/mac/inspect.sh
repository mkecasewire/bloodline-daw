#!/bin/zsh
# Looks at a packed Bloodline.app: nothing missing, nothing that does not belong there, signed as designed, for both processors.
# Usage: desktop/mac/inspect.sh /Applications/Bloodline.app
set -eu
here=${0:A:h}
app=$1
resources=$app/Contents/Resources
inner="$resources/companion/Bloodline Companion.app"
fail() { echo "$1" >&2; exit 1 }

for file in app.asar app-update.yml site/index.html site/app.wasm site/engine.wasm site/licences/index.json; do
  [[ -s $resources/$file ]] || fail "Missing $file"
done
strange=$(find $app -name '*.blood' -o -name '*.pem' -o -name '*.key' -o -name '*.p12' -o -name '*.map' -o -name '*.test.*' -o -name '*.cpp' -o -name '*.mm')
[[ -z $strange ]] || fail "Does not belong in the program: $strange"

plist=$app/Contents/Info.plist
[[ $(plutil -extract CFBundleIdentifier raw $plist) == io.github.mkecasewire.bloodline ]] || fail "Another identifier"
[[ $(plutil -extract CFBundleIdentifier raw $inner/Contents/Info.plist) == io.github.mkecasewire.bloodline.companion ]] || fail "The companion inside needs a name of its own"
! plutil -extract CFBundleURLTypes xml1 -o /dev/null $inner/Contents/Info.plist 2>/dev/null || fail "The companion inside announces an address"
echo "macOS $(plutil -extract LSMinimumSystemVersion raw $plist) or newer"

codesign --verify --deep --strict --verbose=2 $app
allowed=$(plutil -convert json -o - $here/entitlements.plist | jq -cS .)
for part in $app $app/Contents/Frameworks/*.app $inner; do
  codesign --verify --strict $part
  codesign --display --verbose=2 $part 2>&1 | grep -q 'flags=.*adhoc.*runtime' || fail "Not the hardened runtime, signed for no maker: $part"
  given=$(codesign --display --entitlements - --xml $part 2>/dev/null | plutil -convert json -o - - | jq -cS .)
  [[ $given == $allowed ]] || fail "Other exceptions than designed: $part $given"
done
for program in $app/Contents/MacOS/Bloodline $app/Contents/Frameworks/*.app/Contents/MacOS/* $app/Contents/Frameworks/Electron\ Framework.framework/Versions/A/Electron\ Framework $inner/Contents/MacOS/*; do
  lipo $program -verify_arch arm64 x86_64 || fail "Not for both processors: $program"
done
echo "All is well"
