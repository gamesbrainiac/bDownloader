#!/usr/bin/env bash
# Decides what installers.yml builds, and stops early when it cannot: the app, or, only when a person ticks
# `standin` in a run by hand, a stand-in that is marked as a test.
# Reads GITHUB_EVENT_NAME, GITHUB_REF_NAME and STANDIN; writes version= and test= to GITHUB_OUTPUT.
# BD_ROOT is the checkout (default: the one this script is in), so that tests can point elsewhere.
set -euo pipefail
root=${BD_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}
# shellcheck source=common.sh
. "$(dirname "${BASH_SOURCE[0]}")/common.sh"

# The app's own version, which its files and its packages share.
app_version() {
    sed -n 's/^pub const APP_VERSION: str = "\([^"]*\)"$/\1/p' "$root/pkg/store/lib.blood" 2>/dev/null || true
}

if [ "${STANDIN:-}" = true ] && [ "${GITHUB_EVENT_NAME:-}" = workflow_dispatch ]; then
    version=0.0.0
    test=1
elif [ ! -d "$root/apps/bdownloader" ]; then
    die "there is no app to package: apps/bdownloader does not exist"
else
    test=
    own=$(app_version)
    [ -n "$own" ] || die "pkg/store/lib.blood names no APP_VERSION"
    if [ "${GITHUB_EVENT_NAME:-}" = push ]; then
        case ${GITHUB_REF_NAME:-} in
            v*) version=${GITHUB_REF_NAME#v} ;;
            *) die "not a release tag: ${GITHUB_REF_NAME:-}" ;;
        esac
        check_version "$version"
        [ "${version%%-*}" = "$own" ] || die "the tag says $version, and the app says $own (APP_VERSION in pkg/store/lib.blood)"
    else
        version=$own
    fi
fi
check_version "$version"

printf 'version=%s\ntest=%s\n' "$version" "$test" >> "${GITHUB_OUTPUT:?}"
if [ -n "$test" ]; then
    echo "packaging a stand-in as $version, marked as a test"
else
    echo "building the app and packaging it as $version"
fi
