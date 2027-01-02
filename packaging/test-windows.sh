#!/usr/bin/env bash
# Installs, tries and removes what is in the .msi in <folder>, in Git Bash on Windows. For a test machine.
#
#   packaging/test-windows.sh <folder with the .msi> [<fakehost.exe>]
#
# With the fake host of app/build-fakehost, the .msi has the app. It downloads a file from that host, by the command
# line as a person would: `bdownloader add LINK`, which starts the app, and then `bdownloader start`. The file must be
# byte for byte the host's. Then it looks at a good plugin file and at hostile ones. Without the fake host, the .msi has the stand-in, which is only started.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
fail() { echo "FAIL: $*" >&2; exit 1; }
[ $# = 1 ] || [ $# = 2 ] || { echo "usage: $0 <folder with the .msi> [<fakehost.exe>]" >&2; exit 1; }
fakehost=
[ $# = 1 ] || { [ -f "$2" ] || fail "no such program: $2"; fakehost=$(cd "$(dirname "$2")" && pwd)/$(basename "$2"); }
cd "$1"
sha256sum -c ./*.msi.sha256
msi=$(cygpath -w "$PWD"/*.msi)
folder=$(cygpath -u "$LOCALAPPDATA")/Programs/bDownloader
work=$(mktemp -d)
host=
trap '[ -z "$host" ] || kill "$host" 2>/dev/null || :; rm -rf "$work"' EXIT
# msiexec options start with a slash, which Git Bash would turn into paths.
installer() { MSYS_NO_PATHCONV=1 msiexec "$1" "$msi" /qn /norestart /l*v "$(cygpath -w "$work/log")"; }
show_log() { iconv -f UTF-16LE -t UTF-8 "$work/log" | tail -n 60; }
within() { # within SECONDS COMMAND...: whether it works in this time
    local n=$1
    shift
    while [ "$n" -gt 0 ]; do "$@" && return 0; n=$((n - 1)); sleep 1; done
    return 1
}

[ ! -e "$folder" ] || fail "$folder exists before the test"
if [ -n "$fakehost" ]; then
    data=$(cygpath -u "$LOCALAPPDATA")/bdownloader
    saved=$(cygpath -u "$USERPROFILE")/Downloads/first.bin
    [ ! -e "$data" ] && [ ! -e "$saved" ] || fail "$data or $saved exists before the test"
else
    data=$(cygpath -u "$APPDATA")/bdownloader-installer-test
    mkdir -p "$data"
    echo mine >"$data/file"
fi

installer /i || { show_log; fail "install"; }
[ -s "$folder/bdownloader-plugins.exe" ] || { show_log; fail "no program for plugin files"; }
[ -s "$folder/licenses/bdownloader.txt" ] || { show_log; fail "no licence"; }

the_app() {
    local link=http://127.0.0.1:8080/files/3000000/first.bin
    "$fakehost" &
    host=$!
    within 20 curl -fsS -o "$work/first.bin" "$link" || fail "the fake host does not answer"
    [ "$(wc -c <"$work/first.bin")" -eq 3000000 ] || fail "the fake host sends another file"
    "$folder/bdownloader.com" add "$link" || fail "the command line takes no link"
    "$folder/bdownloader.com" start || fail "the command line does not start it"
    within 60 cmp -s "$work/first.bin" "$saved" ||
        { "$folder/bdownloader.com" list >&2 || :; ls -l "$(dirname "$saved")" >&2; fail "the file from the fake host is not there, or differs"; }
    echo "ok: the app downloads a file from the fake host, byte for byte"
    # As a person closes it. Its name says that it is experimental.
    pwsh -NoProfile -Command '
        $ErrorActionPreference = "Stop"
        $window = Get-Process -Name bdownloader | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1
        if (-not $window) { throw "the app has no window" }
        if ($window.MainWindowTitle -cne "bDownloader (experimental)") { throw "the window is called $($window.MainWindowTitle)" }
        [void]$window.CloseMainWindow()
        Get-Process -Name bdownloader -ErrorAction SilentlyContinue | Wait-Process -Timeout 30
    ' || fail "the window has another name, or closing it does not end the app"
    echo "ok: the window's name says experimental, and closing it ends the app"
}
plugin_files() {
    local files=$1/../docker/pluginfiles
    "$folder/bdownloader.com" plugin check "$(cygpath -w "$files/kept/sdk-1.0.wasm")" || fail "a good plugin file is refused"
    for bad in loop_at_start huge_memory imports; do
        ! "$folder/bdownloader.com" plugin check "$(cygpath -w "$files/hostile/$bad.wasm")" >"$work/check" 2>&1 || fail "the hostile plugin file $bad is taken"
        # Refused for what it is, and not because nothing runs.
        grep -Eq 'does not say what it is|its memory is too large|asks for access' "$work/check" || { cat "$work/check" >&2; fail "no reason for refusing $bad"; }
    done
    [ -z "$(ls -d "$(cygpath -u "$LOCALAPPDATA")"/Packages/bdownloader.plugin.* 2>/dev/null)" ] || fail "something of a container is left"
    echo "ok: plugin files run in a program of their own, hostile ones are refused, and no container is left"
}
if [ -n "$fakehost" ]; then
    the_app
    plugin_files "$here"
else
    "$folder/bdownloader.exe" | grep -q 'TEST ONLY' || fail "the installed program did not start"
    "$folder/bdownloader-plugins.exe" | grep -q 'TEST ONLY' || fail "the program for plugin files did not start"
    "$folder/bdownloader.com" | grep -q 'TEST ONLY' || fail "the program for terminals did not start"
fi

installer /x || { show_log; fail "remove"; }
[ ! -e "$folder" ] || { ls -lR "$folder" >&2; fail "something of the program is left after removal"; }
if [ -n "$fakehost" ]; then
    cmp "$work/first.bin" "$saved" && grep -q first.bin "$data/downloads.json" || fail "a user file is gone or changed"
    rm -r "$saved" "$data"
else
    grep -q mine "$data/file" || fail "a user file changed"
    rm -r "$data"
fi
echo "ok: .msi installs, starts and is removed; user files kept; checksum matches"
