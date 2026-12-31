#!/bin/bash
# CI only. Use a fresh Ubuntu runner under Xvfb. Never run the app as root.
set -euo pipefail
folder=$(mktemp -d)
export XDG_DATA_HOME="$folder/share" XDG_CONFIG_HOME="$folder/config"
export BLOODLINE_DATA="$XDG_DATA_HOME/Bloodline"
copies="$folder/Documents/Bloodline"
mkdir -p "$BLOODLINE_DATA" "$copies" "$XDG_CONFIG_HOME" "$XDG_DATA_HOME/applications"
song="$copies/keep this.bloodline"
cp tools/old_songs/8.bloodline "$song"
cp "$song" "$BLOODLINE_DATA/keep.bloodline"
printf '[Desktop Entry]\nType=Application\nName=Player\nExec=/bin/true %%F\nMimeType=audio/midi;\n' > "$XDG_DATA_HOME/applications/player.desktop"
xdg-mime default player.desktop audio/midi

inspect() {
  local resources=$1/resources
  test -x "$resources/companion/BloodlineCompanion"
  grep -q LICENSE-clap.txt "$resources/site/licences/index.json"
  for file in app.asar site/index.html site/app.wasm site/engine.wasm; do test -s "$resources/$file"; done
  find "$resources" -type f > "$folder/files"
  desktop/node_modules/.bin/asar list "$resources/app.asar" >> "$folder/files"
  if grep -Ei '\.(blood|map|pem|p12|pfx|key|cpp|cc|h|hpp|ts|tsx)$|\.(test|spec)\.|/(test|tests|__tests__)/' "$folder/files"; then exit 1; fi
}

launch() {
  rm -f "$BLOODLINE_DATA/DevToolsActivePort"
  "$1" --remote-debugging-port=0 --disable-gpu &
  pid=$!
  for i in {1..120}; do
    # On Wayland the program starts itself once more, so this process ends.
    test "${XDG_SESSION_TYPE:-}" = wayland || kill -0 "$pid"
    if test -s "$BLOODLINE_DATA/DevToolsActivePort"; then
      port=$(head -1 "$BLOODLINE_DATA/DevToolsActivePort")
      if curl -fsS "http://127.0.0.1:$port/json/list" | jq -e 'any(.[]; .type == "page" and .url == "bloodline://app/" and (.title | contains("Bloodline")))'; then
        xdotool search --onlyvisible --class '^bloodline$' && return 0
      fi
    fi
    sleep .5
  done
  echo 'Bloodline did not show its page' >&2
  exit 1
}

sudo apt-get install -y ./out/desktop/*.deb
inspect /opt/Bloodline
test "$(cat /opt/Bloodline/resources/package-type)" = deb
if sudo apparmor_status --enabled; then test -f /etc/apparmor.d/bloodline; fi
test "$(xdg-mime query default audio/midi)" = player.desktop
# As a file manager sees it. Without a desktop, xdg-mime looks only at the content of a file.
kind() { gio info -a standard::content-type "$1" | sed -n 's/.*standard::content-type: //p'; }
test "$(kind "$song")" = application/x-bloodline
test "$(xdg-mime query default application/x-bloodbackup)" = bloodline.desktop
printf x | gzip > "$folder/set.als"
test "$(kind "$folder/set.als")" = application/x-ableton-live-set
test "$(xdg-mime query default application/x-ableton-live-set)" = bloodline.desktop
launch /usr/bin/bloodline
# Observe a read by the program, not merely a successful request to the desktop.
inotifywait -t 30 -e access "$song" 2>"$folder/watch" &
watcher=$!
until grep -q 'Watches established' "$folder/watch"; do kill -0 "$watcher"; sleep .1; done
gio open "$song"
wait "$watcher"
# Closing while the song is still being stored asks a question, and nobody is here to answer it.
until xdotool search --name '^Song of version 8 '; do kill -0 "$pid"; sleep .1; done
sleep 5
kill "$pid"
wait "$pid" || true
# On a Wayland desktop the window has to appear too, through its X11.
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-$folder/runtime}
mkdir -p -m 700 "$XDG_RUNTIME_DIR"
weston --backend=headless --renderer=pixman --xwayland --socket=bloodline-check --idle-time=0 >"$folder/weston" 2>&1 &
weston=$!
until grep -q 'display :' "$folder/weston"; do kill -0 "$weston"; sleep .1; done
(
  export XDG_SESSION_TYPE=wayland WAYLAND_DISPLAY=bloodline-check
  DISPLAY=$(grep -om1 'display :[0-9]*' "$folder/weston" | cut -d' ' -f2) launch /usr/bin/bloodline
)
pkill -TERM -f '^/opt/Bloodline/bloodline --ozone-platform=x11'
while pgrep -f '^/opt/Bloodline/bloodline' >/dev/null; do sleep .1; done
kill "$weston"
sudo apt-get purge -y bloodline
test ! -e /opt/Bloodline/bloodline
test ! -e /etc/apparmor.d/bloodline
test ! -e /usr/share/applications/bloodline.desktop
for copy in "$song" "$BLOODLINE_DATA/keep.bloodline"; do cmp tools/old_songs/8.bloodline "$copy"; done

image=$(realpath out/desktop/*.AppImage)
(cd "$folder" && "$image" --appimage-extract >/dev/null)
inspect "$folder/squashfs-root"
launch "$image"
kill "$pid"
wait "$pid" || true
test ! -f "$XDG_DATA_HOME/applications/bloodline-companion.desktop"
rm -rf "$folder"
