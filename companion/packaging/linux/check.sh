#!/bin/sh
# Unpacks the packed companion into a new folder and uses it there, with the test plugin and a new home folder.
# Usage: companion/packaging/linux/check.sh <Bloodline-Companion-….tar.gz> <Rude.vst3> [folder for the plugin]
# The folder is ~/.vst3 of the new home. Another one, such as /usr/lib64/vst3, is only for a container: the plugin stays there.
# It needs Node 22 and the programs that companion/README.md names for the tests.
set -eu
root=$(cd "$(dirname "$0")/../../.." && pwd)
place=$(mktemp -d)
trap 'rm -rf "$place"' EXIT
tar -C "$place" -xzf "$1"
export HOME="$place/home" XDG_RUNTIME_DIR="$place/run"
plugins=${3:-$HOME/.vst3}
mkdir -p -m 700 "$XDG_RUNTIME_DIR"
mkdir -p "$HOME" "$plugins/Rude.vst3/Contents/x86_64-linux"
cp "$2" "$plugins/Rude.vst3/Contents/x86_64-linux/Rude.so"
exe=$place/bloodline-companion/BloodlineCompanion
xvfb-run -a sh -c 'openbox & node "$@"' - "$root/companion/check.mjs" "$exe"
xvfb-run -a -s '-screen 0 1280x900x24' sh -c 'openbox & node "$@"' - "$root/companion/test/linux_window.mjs" "$exe"
