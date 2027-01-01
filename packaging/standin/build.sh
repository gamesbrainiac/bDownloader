#!/usr/bin/env bash
# Compiles the Linux stand-in program, for this machine's architecture, into <output folder>.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
[ $# = 1 ] || { echo "usage: $0 <output folder>" >&2; exit 1; }
# shellcheck source=../docker-args.sh
. "$here/../docker-args.sh"
DOCKER_BUILDKIT=1 docker build ${build_args[@]+"${build_args[@]}"} --output "type=local,dest=$1" "$here"
