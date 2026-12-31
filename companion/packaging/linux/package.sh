#!/bin/sh
# Builds the companion for 64-bit PCs and packs it with its icon, for Ubuntu 22.04 and anything newer. Publishes nothing.
# Usage, on Ubuntu 22.04: companion/packaging/linux/package.sh [more words for cmake]     The result is in out/companion-linux/.
set -eu
root=$(cd "$(dirname "$0")/../../.." && pwd)
out=$root/out/companion-linux
folder=$out/bloodline-companion

cmake -S "$root/companion" -B "$out/build" "$@"
cmake --build "$out/build" --parallel
rm -rf "$folder"
mkdir -p "$folder"
strip -o "$folder/BloodlineCompanion" "$out/build/BloodlineCompanion"
cp "$root/web/icons/bloodline-512.png" "$folder/bloodline-companion.png"
cp "$root/LICENSE" "$folder/LICENSE.txt"
cp "$root/companion/LICENSE-vst3sdk.txt" "$root/companion/LICENSE-clap.txt" "$folder/"
chmod 755 "$folder" "$folder/BloodlineCompanion"

# A program that was built on a newer system does not start on Ubuntu 22.04. Any other library could clash with one of a plugin, or be missing.
needs=$(objdump -p "$folder/BloodlineCompanion")
for limit in GLIBC_2.35 GLIBCXX_3.4.30 CXXABI_1.3.13; do
  name=${limit%_*}
  newest=$(echo "$needs" | grep -o "${name}_[0-9.]*" | sort -V | tail -n 1)
  [ "$(printf '%s\n' "$newest" "$limit" | sort -V | tail -n 1)" = "$limit" ] || { echo "It needs $newest, and Ubuntu 22.04 has only $limit. Build it there." >&2; exit 1; }
done
others=$(echo "$needs" | awk '$1 == "NEEDED" { print $2 }' | grep -vxE 'lib(X11\.so\.6|stdc\+\+\.so\.6|gcc_s\.so\.1|m\.so\.6|c\.so\.6)|ld-linux-x86-64\.so\.2' || true)
[ -z "$others" ] || { echo "It needs other libraries: $others" >&2; exit 1; }

# All systems have the version of the Mac.
version=$(sed -n '/CFBundleShortVersionString/{n;s/.*<string>\(.*\)<.*/\1/p;}' "$root/companion/src/mac/Info.plist.in")
file=$out/Bloodline-Companion-$version-linux.tar.gz
tar -C "$out" --owner=0 --group=0 --numeric-owner --sort=name -czf "$file" bloodline-companion
echo "$file"
sha256sum "$file"
