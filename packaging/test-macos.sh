#!/usr/bin/env bash
# Installs, starts and removes the app from the .dmg in <folder>, on macOS. For a test machine.
# BD_TEST=1: the .dmg holds the stand-in, which only says a line.
set -euo pipefail
fail() { echo "FAIL: $*" >&2; exit 1; }
[ $# = 1 ] || { echo "usage: $0 <folder with the .dmg>" >&2; exit 1; }
cd "$1"
shasum -a 256 -c ./*.dmg.sha256
app=/Applications/bDownloader.app
[ ! -e "$app" ] || fail "$app exists before the test"
mount=$(mktemp -d)
mine=$(mktemp -d)
echo mine > "$mine/file"
hdiutil attach -nobrowse -readonly -mountpoint "$mount" ./*.dmg >/dev/null
trap 'hdiutil detach "$mount" >/dev/null 2>&1 || true' EXIT
[ "$(readlink "$mount/Applications")" = /Applications ] || fail "no link to the Applications folder"
cp -R "$mount/bDownloader.app" /Applications/
codesign --verify --strict "$app"
plutil -lint "$app/Contents/Info.plist"
[ -s "$app/Contents/Resources/licenses/bdownloader.txt" ] || fail "no licence"
if [ "${BD_TEST:-}" = 1 ]; then
    "$app/Contents/MacOS/bdownloader" | grep -q 'TEST ONLY' || fail "the installed program did not start"
else
    # Libraries of the system only: one of Homebrew is not on a user's Mac.
    others=$(otool -L "$app/Contents/MacOS/bdownloader" | tail -n +2 | awk '{ print $1 }' | grep -vE '^(/usr/lib/|/System/Library/)' || true)
    [ -z "$others" ] || fail "the program needs libraries that a Mac does not have: $others"
    # A home of its own. Short, because the path of the app's socket is part of it and may not be long.
    home=$(mktemp -d /tmp/bd.XXXXXX)
    HOME=$home "$app/Contents/MacOS/bdownloader" >"$home/app.log" 2>&1 &
    pid=$!
    started=0
    for _ in $(seq 60); do
        if HOME=$home "$app/Contents/MacOS/bdownloader" status >/dev/null 2>&1; then started=1; break; fi
        kill -0 "$pid" 2>/dev/null || break
        sleep 1
    done
    [ $started = 1 ] || { cat "$home/app.log" >&2; fail "the installed app did not start"; }
    kill "$pid"
    wait "$pid" 2>/dev/null || true
    rm -rf "$home"
fi
rm -r "$app"
grep -q mine "$mine/file" || fail "a user file changed"
echo "ok: .dmg installs, the app starts and is removed; checksum matches"
