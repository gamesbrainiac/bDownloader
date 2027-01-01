#!/usr/bin/env bash
# Installs, starts and removes the stand-in from the .dmg in <folder>, on macOS. For a test machine.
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
"$app/Contents/MacOS/bdownloader" | grep -q 'TEST ONLY' || fail "the installed program did not start"
rm -r "$app"
grep -q mine "$mine/file" || fail "a user file changed"
echo "ok: .dmg installs, starts and is removed; checksum matches"
