#!/usr/bin/env bash
# Installs, starts and removes the stand-in from the .msi in <folder>, in Git Bash on Windows.
# For a test machine.
set -euo pipefail
fail() { echo "FAIL: $*" >&2; exit 1; }
[ $# = 1 ] || { echo "usage: $0 <folder with the .msi>" >&2; exit 1; }
cd "$1"
sha256sum -c ./*.msi.sha256
msi=$(cygpath -w "$PWD"/*.msi)
folder=$(cygpath -u "$LOCALAPPDATA")/Programs/bDownloader
settings=$(cygpath -u "$APPDATA")/bdownloader-installer-test
log=$(mktemp)
# msiexec options start with a slash, which Git Bash would turn into paths.
installer() { MSYS_NO_PATHCONV=1 msiexec "$1" "$msi" /qn /norestart /l*v "$(cygpath -w "$log")"; }
show_log() { iconv -f UTF-16LE -t UTF-8 "$log" | tail -n 60; }
[ ! -e "$folder" ] || fail "$folder exists before the test"
mkdir -p "$settings"
echo mine > "$settings/file"
installer /i || { show_log; fail "install"; }
[ -s "$folder/licenses/bdownloader.txt" ] || { show_log; fail "no licence"; }
"$folder/bdownloader.exe" | grep -q 'TEST ONLY' || fail "the installed program did not start"
"$folder/bdownloader.com" | grep -q 'TEST ONLY' || fail "the program for terminals did not start"
installer /x || { show_log; fail "remove"; }
[ ! -e "$folder/bdownloader.exe" ] && [ ! -e "$folder/bdownloader.com" ] || fail "the program is left after removal"
grep -q mine "$settings/file" || fail "a user file changed"
rm -r "$settings"
echo "ok: .msi installs, starts and is removed; user files kept; checksum matches"
