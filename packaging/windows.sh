#!/usr/bin/env bash
# Makes the experimental Windows x86-64 .msi from a built program. Runs in Git Bash on Windows.
#
#   packaging/windows.sh <program.exe> <version> <output folder>
#
# Installs for the current user only, so it needs no administrator rights. Builds with WiX 5.0.2,
# downloaded from nuget.org and checked by its SHA-256. BD_TEST=1 marks a test. BD_LICENSES names
# the bundled licences. The program for plugin files, bdownloader-plugins.exe, is beside <program.exe>. BD_DRY_RUN=1 prints the tool calls and leaves the staged files in the
# output folder. app/build builds the program.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=common.sh
. "$here/common.sh"
read_arguments "$@"

wix_version=5.0.2
wix_sum=f30ef0c74e2a986126539c5780be93ac24e8136eaf723b1937b26272703ae173
msi=$out/bdownloader-$version-windows-x86_64-experimental$(test_mark).msi
# Windows Installer versions are numbers only, each with a limit.
numbers=${version%%-*}
IFS=. read -r major minor patch <<< "$numbers"
[ "$major" -le 255 ] && [ "$minor" -le 255 ] && [ "$patch" -le 65535 ] || die "version too large for an .msi: $version"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
stage=$work/stage
mkdir -p "$stage"
cp "$program" "$stage/bdownloader.exe"
# It would not start on a computer without Visual C++, and the .msi does not bring these DLLs.
if grep -aqi 'vcruntime140' "$program"; then die "the program needs a DLL of Visual C++: build it as windows/build.ps1 does"; fi
copy_licences "$(dirname "$here")" "$stage/licenses"
# A stand-in has no window, and is good for both.
node "$here/windows/console.mjs" "$stage/bdownloader.exe" "$stage/bdownloader.com" ||
    { [ "${BD_TEST:-}" = 1 ] && cp "$program" "$stage/bdownloader.com"; } || die "the program must have a window"
if [ -f "$(dirname "$program")/bdownloader-plugins.exe" ]; then
    cp "$(dirname "$program")/bdownloader-plugins.exe" "$stage/"
    node "$here/windows/libraries.mjs" "$stage/bdownloader-plugins.exe" || die "the program for plugin files would not start without the window system"
    node "$here/windows/engine.mjs" "$stage/bdownloader.exe" "$stage/bdownloader-plugins.exe" || die "the engine for plugin files must be in bdownloader-plugins.exe, and only there"
elif [ "${BD_TEST:-}" = 1 ]; then
    cp "$program" "$stage/bdownloader-plugins.exe"
else
    die "there is no program for plugin files beside $program"
fi
node "$here/icon.mjs" ico "$stage/bdownloader.ico"
# The .msi takes exactly these files, so they are what is checked.
"$here/check.sh" "$stage" "$(licences_to_check licenses)"

# Windows tools want Windows paths.
winpath() {
    if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s\n' "$1"; fi
}

run curl -fsSL --proto '=https' --retry 3 -o "$work/wix.$wix_version.nupkg" \
    "https://api.nuget.org/v3-flatcontainer/wix/$wix_version/wix.$wix_version.nupkg"
if [ "${BD_DRY_RUN:-}" != 1 ]; then
    echo "$wix_sum  $work/wix.$wix_version.nupkg" | sha256sum -c -
fi
# Only the checked file may be the source of the tool.
printf '<configuration><packageSources><clear /><add key="checked" value="%s" /></packageSources></configuration>\n' \
    "$(winpath "$work")" > "$work/nuget.config"
run dotnet tool install wix --version "$wix_version" --tool-path "$(winpath "$work/tool")" \
    --configfile "$(winpath "$work/nuget.config")"
export DOTNET_ROLL_FORWARD=Major
run "$work/tool/wix" build -arch x64 -d "Version=$numbers" -d "Stage=$(winpath "$stage")" \
    -o "$(winpath "$msi")" "$(winpath "$here/windows/bdownloader.wxs")"

if [ "${BD_DRY_RUN:-}" = 1 ]; then
    cp -R "$stage" "$out/stage"
    echo "dry run: would have written $msi"
else
    rm -f "${msi%.msi}.wixpdb"
    checksum "$msi"
    ls -l "$out"
fi
