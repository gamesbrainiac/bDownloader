#!/usr/bin/env bash
# Starts an installed JDownloader without a window and without a network.
#
#   docker/jdownloader/run.sh <folder> <container name> [docker run arguments...]
#
# JD_NETWORK  a Docker network to use instead of none (for the benchmark: an --internal one)
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
. "$here/common.sh"

[ $# -ge 2 ] || { echo "usage: $0 <folder> <name> [docker run arguments...]" >&2; exit 2; }
folder=$(cd "$1" && pwd)
name=$2
shift 2
jd_container "$name" "$folder" "${JD_NETWORK:-none}" 'exec java -jar JDownloader.jar -norestart >/dev/null 2>&1' "$@"
