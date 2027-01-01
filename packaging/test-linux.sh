#!/usr/bin/env bash
# Builds the Linux packages of the stand-in twice, compares them, then installs, starts and removes
# them in empty Ubuntu, Debian and Fedora containers. Needs Docker and the network.
#
#   packaging/test-linux.sh <scratch folder>
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
[ $# = 1 ] || { echo "usage: $0 <scratch folder>" >&2; exit 1; }
mkdir -p "$1"
dir=$(cd "$1" && pwd)

"$here/standin/build.sh" "$dir/program"
for n in first second; do
    BD_TEST=1 SOURCE_DATE_EPOCH=1767225600 "$here/linux.sh" "$dir/program/bdownloader" 0.0.0 "$dir/$n"
done
diff -r "$dir/first" "$dir/second"
echo "reproducible: both builds are the same, byte for byte"

# A proxy and its CA, if this machine needs them. Only these test containers see them.
args=()
proxy=${HTTPS_PROXY:-${https_proxy:-}}
if [ -n "$proxy" ]; then
    args+=(-e "HTTPS_PROXY=$proxy" -e "https_proxy=$proxy")
    case $proxy in *//127.0.0.1:* | *//localhost:*) args+=(--network host) ;; esac
fi
ca=${BUILD_CA_FILE:-${SSL_CERT_FILE:-}}
if [ -n "$ca" ] && [ -f "$ca" ]; then args+=(-v "$ca:/run/ca.crt:ro"); fi

images="ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09
debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
fedora:44@sha256:15da97ed9aa94dd3d92c3925eb89520f6c80e07ea7ee24cba848d1f8b6912b3e"
for image in $images; do
    echo "=== ${image%@*}"
    docker run --rm ${args[@]+"${args[@]}"} -v "$dir/first:/pkg:ro" -v "$here/test-inside.sh:/test.sh:ro" \
        "$image" bash /test.sh
done
echo "all containers passed"
