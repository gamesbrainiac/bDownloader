#!/usr/bin/env bash
# Decides what installers.yml builds, and stops early when there is nothing to build.
# Reads GITHUB_EVENT_NAME, GITHUB_REF_NAME and STANDIN; writes version= and test= to GITHUB_OUTPUT.
# BD_ROOT is the checkout (default: the one this script is in), so that tests can point elsewhere.
set -euo pipefail
root=${BD_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}
# shellcheck source=common.sh
. "$(dirname "${BASH_SOURCE[0]}")/common.sh"

if [ "${GITHUB_EVENT_NAME:-}" = push ]; then
    case ${GITHUB_REF_NAME:-} in
        v*) version=${GITHUB_REF_NAME#v} ;;
        *) die "not a release tag: ${GITHUB_REF_NAME:-}" ;;
    esac
else
    version=0.0.0
fi
check_version "$version"

if [ "${STANDIN:-}" = true ] && [ "${GITHUB_EVENT_NAME:-}" = workflow_dispatch ]; then
    test=1
elif [ ! -d "$root/apps/bdownloader" ]; then
    die "there is no app to package yet: apps/bdownloader does not exist. To try the installers, start this workflow by hand with 'standin' ticked."
else
    die "apps/bdownloader exists, but building it for release is not set up yet (phase-7-release tasks 1.2, 1.3 and 1.13)."
fi

printf 'version=%s\ntest=%s\n' "$version" "$test" >> "${GITHUB_OUTPUT:?}"
echo "packaging a stand-in as $version, marked as a test"
