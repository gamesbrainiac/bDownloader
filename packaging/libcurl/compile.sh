#!/usr/bin/env bash
# Checks curl's source archive and builds libcurl from it. ./build runs it: on Linux in a container
# without a network, on macOS directly. It runs nothing from the archive but curl's own build.
#
#   compile.sh ARCHIVE SIGNATURE AWSLC OUT
#
# ARCHIVE    curl-<version>.tar.xz, and SIGNATURE its .asc
# AWSLC      the unpacked AWS-LC archive that Blood's tls.awslc pins
# OUT        gets include/, lib/ (libcurl and AWS-LC) and licenses/
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=pin.sh
. "$here/pin.sh"
archive=$1 signature=$2 awslc=$3 out=$4
die() { echo "libcurl: $1" >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
[ "$(sha256 "$archive")" = "$CURL_SHA256" ] || die "the archive is not the pinned one (SHA-256 differs)"
command -v gpg >/dev/null || die "gpg is needed to check curl's signature"
mkdir -m 700 "$work/gpg"
gpg --homedir "$work/gpg" --batch --quiet --import "$here/curl-key.asc"
status=$(gpg --homedir "$work/gpg" --batch --status-fd 1 --verify "$signature" "$archive" 2>/dev/null) ||
    die "the signature of the archive is not good"
grep -q "^\[GNUPG:\] VALIDSIG $CURL_SIGNER " <<<"$status" || die "the archive is not signed with curl's release key"
echo "libcurl: curl $CURL_VERSION has the pinned SHA-256 and a good signature of $CURL_SIGNER"

mkdir "$work/src" "$work/openssl" "$work/openssl/lib"
tar -xf "$archive" -C "$work/src" --strip-components=1
cp -R "$awslc/include" "$work/openssl/include"
# CMake looks for OpenSSL by these names.
cp "$awslc/lib/libanomaly_awslc_ssl.a" "$work/openssl/lib/libssl.a"
cp "$awslc/lib/libanomaly_awslc_crypto.a" "$work/openssl/lib/libcrypto.a"

jobs=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 2)
cmake -C "$here/options.cmake" -S "$work/src" -B "$work/build" -DCMAKE_INSTALL_PREFIX="$work/install" \
    -DCMAKE_INSTALL_LIBDIR=lib -DCMAKE_POSITION_INDEPENDENT_CODE=ON \
    -DCURL_USE_OPENSSL=ON -DOPENSSL_ROOT_DIR="$work/openssl" >"$work/configure.log" 2>&1 ||
    { cat "$work/configure.log" >&2; die "cmake could not configure curl"; }
cmake --build "$work/build" --parallel "$jobs" >"$work/build.log" 2>&1 ||
    { tail -n 60 "$work/build.log" >&2; die "curl does not build"; }
cmake --install "$work/build" >/dev/null

mkdir -p "$out/include" "$out/lib" "$out/licenses"
cp -R "$work/install/include/curl" "$out/include/"
cp "$work/install/lib/libcurl.a" "$awslc/lib/libanomaly_awslc_ssl.a" "$awslc/lib/libanomaly_awslc_crypto.a" "$out/lib/"
cp "$work/src/COPYING" "$out/licenses/curl"
cp -R "$awslc/licenses/." "$out/licenses/"

# The library as it is: which protocols, TLS and proxies it has.
frameworks=()
[ "$(uname -s)" != Darwin ] || frameworks=(-framework CoreFoundation -framework SystemConfiguration)
"${CC:-clang}" -Wall -Werror -DCURL_STATICLIB -I"$out/include" "$here/protocols.c" -o "$work/protocols" \
    "$out/lib/libcurl.a" "$out/lib/libanomaly_awslc_ssl.a" "$out/lib/libanomaly_awslc_crypto.a" -lpthread -ldl \
    ${frameworks[@]+"${frameworks[@]}"}
"$work/protocols" >"$out/features.txt" || { cat "$out/features.txt" >&2; die "this libcurl is not what we ship"; }
sed 's/^/libcurl: /' "$out/features.txt"
