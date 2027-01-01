#!/usr/bin/env bash
# Makes the Linux .deb, .rpm, AppImage and .tar.gz of a built program, in Docker.
#
#   packaging/linux.sh <program> <version> <output folder>
#
# The architecture (x86-64 or arm64) is read from the program. BD_TEST=1 marks the files as a
# test. BD_LICENSES names the licences of everything bundled. SOURCE_DATE_EPOCH sets all file
# times (default: the last commit's). BD_PACKAGER_IMAGE names the image that does the work.
# HTTPS_PROXY and BUILD_CA_FILE (or SSL_CERT_FILE) are passed to the image build if set.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
root=$(dirname "$here")
# shellcheck source=common.sh
. "$here/common.sh"
read_arguments "$@"

image=${BD_PACKAGER_IMAGE:-bdownloader-packager}
# shellcheck source=docker-args.sh
. "$here/docker-args.sh"
DOCKER_BUILDKIT=1 docker build ${build_args[@]+"${build_args[@]}"} --tag "$image" "$here/linux"

epoch=${SOURCE_DATE_EPOCH:-$(git -C "$root" log -1 --format=%ct 2>/dev/null || echo 315532800)}

# Only what is needed goes into the container.
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
copy_licences "$root" "$stage/licenses"
cp "$program" "$stage/bdownloader"
# The app's build leaves the program's names beside it. An x86-64 release is checked with them.
symbols=
if [ -f "$program.symbols" ]; then
    cp "$program.symbols" "$stage/bdownloader.symbols"
    symbols=/in/bdownloader.symbols
elif [ -n "${BD_LICENSES:-}" ] && [ "$(od -An -j18 -N2 -tu2 "$program" | tr -d ' ')" = 62 ]; then
    die "no $program.symbols: without it the processor that the program needs cannot be checked"
fi
cp "$here/linux/inside.sh" "$here/linux/bdownloader.desktop" "$here/linux/appimage-runtime.txt" "$here/icon.svg" \
    "$here/common.sh" "$here/check.sh" "$stage/"
chmod -R a+rX "$stage"

docker run --rm --network none --user "$(id -u):$(id -g)" \
    -e "BD_TEST=${BD_TEST:-}" -e "BD_LICENSES=${BD_LICENSES:+/in/licenses}" -e "SOURCE_DATE_EPOCH=$epoch" -e HOME=/tmp -e "BD_SYMBOLS=$symbols" \
    -v "$stage:/in:ro" -v "$out:/out" "$image" bash /in/inside.sh "$version"
