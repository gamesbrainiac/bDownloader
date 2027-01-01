#!/usr/bin/env bash
# Builds the spike under AddressSanitizer (with leak detection) and runs every check.
# Needs: Blood 0.0.30, libcurl4-openssl-dev, curl, libclang-rt-18-dev, python3 with cryptography.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
# A copy outside the workspace, so the spike is a project of its own.
cp -r "$here" "$work/project"
cd "$work/project"
blood build --asan --symbols spike_curl.main -o "$work/spike" 2>&1 | grep -v "icf=safe"
blood build --release spike_curl.main -o "$work/spike-release"
"${CC:-cc}" -shared -fPIC -o "$work/slowdns.so" lab/slowdns.c
python3 -W ignore lab/server.py "$work" & server=$!
trap 'kill "$server"; rm -rf "$work"' EXIT
for _ in $(seq 100); do [ -e "$work/ports.env" ] && break; sleep 0.1; done
export ASAN_OPTIONS=detect_leaks=1:abort_on_error=0
# A proxy in the environment must be ignored, and an OpenSSL config must not weaken TLS 1.2.
export https_proxy=http://127.0.0.1:1 all_proxy=http://127.0.0.1:1 no_proxy='*'
printf 'openssl_conf=a\n[a]\nssl_conf=b\n[b]\nsystem_default=c\n[c]\nMinProtocol=TLSv1\nCipherString=ALL:@SECLEVEL=0\n' > "$work/weak.cnf"
export OPENSSL_CONF="$work/weak.cnf"
for check in basic proxy slow cancel; do "$work/spike" "$work" "$check"; echo "== $check under ASan: exit $?"; done
BLOOD_THREADS=2 "$work/spike" "$work" tasks; echo "== tasks under ASan: exit $?"
LD_PRELOAD="$work/slowdns.so" ASAN_OPTIONS="$ASAN_OPTIONS:verify_asan_link_order=0" "$work/spike" "$work" dns
echo "== dns under ASan: exit $?"
if "$work/spike" "$work" leak 2> "$work/leak.txt"; then echo "leak detection is OFF"; exit 1; fi
echo "== control: an unclosed transfer is reported: $(grep SUMMARY "$work/leak.txt")"
echo "== optimised build, without a sanitizer"
"$work/spike-release" "$work" slow
"$work/spike-release" "$work" cancel
BLOOD_THREADS=2 "$work/spike-release" "$work" tasks
LD_PRELOAD="$work/slowdns.so" "$work/spike-release" "$work" dns
echo "== control: the TLS 1.1 server does answer a client that allows TLS 1.1"
. "$work/ports.env"
curl -sS -x '' --cacert "$work/ca.pem" --tlsv1.0 --ciphers 'ALL:@SECLEVEL=0' -r 0-9 -o /dev/null -D - "https://localhost:$old/file" | grep -i '^x-tls'
