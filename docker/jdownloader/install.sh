#!/usr/bin/env bash
# Installs JDownloader 2, unmodified and without a window, into a new folder.
#
#   docker/jdownloader/install.sh <empty or missing folder>
#
# The installer is pinned by SHA-256. It then updates itself, which cannot be pinned: record the
# versions of each install. Its files come over plain HTTP, so this needs ordinary HTTP; it does not
# work behind a proxy that carries only HTTPS. The install is the only time the program gets a
# network; run.sh gives it none.
#
# JD_INSTALL_SECONDS  how long to wait (default 600)
# JD_INSTALL_NETWORK  the Docker network of the install (default bridge)
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
. "$here/common.sh"

[ $# -eq 1 ] || { echo "usage: $0 <folder>" >&2; exit 2; }
mkdir -p "$1"
folder=$(cd "$1" && pwd)
[ -z "$(ls -A "$folder")" ] || { echo "install: $folder is not empty" >&2; exit 2; }
name=bd-jd-install-$$
limit=${JD_INSTALL_SECONDS:-600}

curl -fsS --proto '=https' --retry 3 -o "$folder/JDownloader.jar" "$JD_JAR_URL"
got=$(sha256sum "$folder/JDownloader.jar" | cut -d' ' -f1)
if [ "$got" != "$JD_JAR_SHA256" ]; then
    echo "install: JDownloader.jar changed: SHA-256 is $got, pinned is $JD_JAR_SHA256" >&2
    exit 1
fi

# The program's own local API, so that a script can drive it. It listens on the loopback only.
mkdir -p "$folder/cfg"
printf '{"deprecatedapienabled":true,"deprecatedapilocalhostonly":true}' \
    > "$folder/cfg/org.jdownloader.api.RemoteAPIConfig.json"

trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
jd_container "$name" "$folder" "${JD_INSTALL_NETWORK:-bridge}" \
    'while :; do java -jar JDownloader.jar -norestart >>/jd/console.txt 2>&1; echo "== exit" >>/jd/console.txt; sleep 5; done'

start=$(date +%s)
last=""
quiet_since=$start
while :; do
    sleep 5
    now=$(date +%s)
    # Only the program's progress lines: the rest of its output holds identifiers.
    line=$(grep -aE '^Update (Message|Progress): [A-Za-z0-9 .%:!-]*$' "$folder/console.txt" 2>/dev/null | tail -n 2 | tr '\n' ' ' || true)
    if [ "$line" != "$last" ]; then
        echo "install: $((now - start)) s: $line"
        last=$line
        quiet_since=$now
    fi
    if [ -f "$folder/Core.jar" ]; then
        if docker exec "$name" curl -fsS -m 3 -o /dev/null http://127.0.0.1:3128/jd/version 2>/dev/null; then
            echo "install: the program answers after $((now - start)) s"
            break
        fi
        if [ $((now - quiet_since)) -ge 120 ]; then
            echo "install: Core.jar is there and nothing changed for 120 s; the local API does not answer"
            break
        fi
    fi
    if [ $((now - start)) -ge "$limit" ]; then
        echo "install: not finished after $limit s; restarts: $(grep -c '^== exit' "$folder/console.txt" || true)" >&2
        exit 1
    fi
done
docker stop -t 60 "$name" >/dev/null
rm -f "$folder/console.txt"
echo "install: done in $(($(date +%s) - start)) s, $(du -sm "$folder" | cut -f1) MiB"
