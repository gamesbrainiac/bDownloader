#!/usr/bin/env bash
# Makes the macOS arm64 .dmg with bDownloader.app, from a built program.
#
#   packaging/macos.sh <program> <version> <output folder>
#
# The app is signed with a Developer ID and notarised only if all of these are set, and otherwise
# gets an ad-hoc signature (needed to run on arm64) and "-unsigned" in its name:
#   MACOS_CERTIFICATE_P12 (base64), MACOS_CERTIFICATE_PASSWORD, MACOS_SIGN_IDENTITY,
#   MACOS_NOTARY_APPLE_ID, MACOS_NOTARY_TEAM_ID, MACOS_NOTARY_PASSWORD
# BD_TEST=1 marks a test. BD_LICENSES names the bundled licences. BD_DRY_RUN=1 prints the macOS
# tool calls instead of making them, and leaves the .app in the output folder.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=common.sh
. "$here/common.sh"
read_arguments "$@"

signed=1
for name in CERTIFICATE_P12 CERTIFICATE_PASSWORD SIGN_IDENTITY NOTARY_APPLE_ID NOTARY_TEAM_ID NOTARY_PASSWORD; do
    var=MACOS_$name
    [ -n "${!var:-}" ] || signed=0
done
suffix=$(test_mark)
[ $signed = 1 ] || suffix=-unsigned$suffix
dmg=$out/bdownloader-$version-macos-arm64$suffix.dmg

work=$(mktemp -d)
keychain=
cleanup() {
    [ -z "$keychain" ] || run security delete-keychain "$keychain" || true
    rm -rf "$work"
}
trap cleanup EXIT

app=$work/dmg/bDownloader.app
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$program" "$app/Contents/MacOS/bdownloader"
chmod 755 "$app/Contents/MacOS/bdownloader"
copy_licences "$(dirname "$here")" "$app/Contents/Resources/licenses"
node "$here/icon.mjs" icns "$app/Contents/Resources/bdownloader.icns"
# Apple's version fields take numbers only.
numbers=${version%%-*}
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleExecutable</key><string>bdownloader</string>
    <key>CFBundleIconFile</key><string>bdownloader</string>
    <key>CFBundleIdentifier</key><string>io.github.gamesbrainiac.bdownloader</string>
    <key>CFBundleName</key><string>bDownloader</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleShortVersionString</key><string>$numbers</string>
    <key>CFBundleVersion</key><string>$numbers</string>
    <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST
# Dragging the app here installs it; moving it to the Bin removes it.
ln -s /Applications "$work/dmg/Applications"
"$here/check.sh" "$work/dmg/bDownloader.app" "$(licences_to_check Contents/Resources/licenses)"

if [ $signed = 1 ]; then
    keychain=$work/signing.keychain-db
    keychain_password=$(openssl rand -hex 24)
    printf '%s' "$MACOS_CERTIFICATE_P12" | base64 --decode > "$work/certificate.p12"
    if [ "${BD_DRY_RUN:-}" = 1 ]; then
        echo "dry run: security create-keychain and import (passwords not shown)"
    else
        security create-keychain -p "$keychain_password" "$keychain"
        security unlock-keychain -p "$keychain_password" "$keychain"
        security import "$work/certificate.p12" -k "$keychain" -P "$MACOS_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
        security set-key-partition-list -S apple-tool:,apple: -s -k "$keychain_password" "$keychain" >/dev/null
    fi
    rm "$work/certificate.p12"
    run codesign --force --options runtime --timestamp --keychain "$keychain" --sign "$MACOS_SIGN_IDENTITY" "$app"
else
    run codesign --force --sign - "$app"
fi
run codesign --verify --strict "$app"

run hdiutil create -volname bDownloader -srcfolder "$work/dmg" -fs HFS+ -format UDZO -ov "$dmg"

if [ $signed = 1 ]; then
    run codesign --force --timestamp --keychain "$keychain" --sign "$MACOS_SIGN_IDENTITY" "$dmg"
    if [ "${BD_DRY_RUN:-}" = 1 ]; then
        echo "dry run: xcrun notarytool submit --wait $dmg (credentials not shown)"
    else
        xcrun notarytool submit "$dmg" --apple-id "$MACOS_NOTARY_APPLE_ID" \
            --team-id "$MACOS_NOTARY_TEAM_ID" --password "$MACOS_NOTARY_PASSWORD" --wait
    fi
    run xcrun stapler staple "$dmg"
fi

if [ "${BD_DRY_RUN:-}" = 1 ]; then
    cp -R "$app" "$out/"
    echo "dry run: would have written $dmg"
else
    # What the finished file holds, not only what went into it.
    mkdir "$work/mount"
    hdiutil attach -nobrowse -readonly -mountpoint "$work/mount" "$dmg" >/dev/null
    checked=0
    "$here/check.sh" "$work/mount/bDownloader.app" "$(licences_to_check Contents/Resources/licenses)" || checked=1
    hdiutil detach "$work/mount" >/dev/null
    [ $checked = 0 ] || { rm -f "$dmg"; die "the .dmg did not pass the check"; }
    checksum "$dmg"
    ls -l "$out"
fi
