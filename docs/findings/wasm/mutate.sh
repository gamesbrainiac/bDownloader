#!/usr/bin/env bash
# Runs changed copies of the sample plugin in the engine under AddressSanitizer and UBSan, in our image.
# Run run.sh with the same DIR first.
#
#   docs/findings/wasm/mutate.sh DIR [FILES]     FILES for each of 3 seeds (default 300: about 25 seconds)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=$(cd "$1" && pwd)
list() { grep -oE "$1" "$here/engine/package.blood" | tr -d '"' | tr '\n' ' '; }
sources=$(list '"(wamr/[^"]*|shim)\.c"')
includes=$(sed -n 's/^ *include_dirs: \["\(.*\)"\]$/-I\1/p; s|^ *"\(wamr/[^"]*[a-z]\)"$|-I\1|p' "$here/engine/package.blood" | grep -v '\.c$' | tr '\n' ' ')
# WAMR compares addresses on the stack, so the sanitizer may not move locals to the heap.
docker run --rm --user 0 --network none -v "$work/app/engine:/engine:ro" -v "$here/mutate.c:/mutate.c:ro" \
    -v "$work/sample.wasm:/sample.wasm:ro" -e ASAN_OPTIONS=detect_leaks=1:detect_stack_use_after_return=0 \
    bdownloader-dev bash -euc "
    cd /engine
    clang -std=gnu11 -O1 -g -fsanitize=address,undefined -fno-sanitize=alignment,function -fno-sanitize-recover=undefined \
        -w $(list '"-D[^"]*"') $includes $sources /mutate.c -lpthread -lm -o /tmp/mutate
    pids=
    for seed in 1 2 3; do /tmp/mutate /sample.wasm \$seed ${2:-300} & pids=\"\$pids \$!\"; done
    for pid in \$pids; do wait \$pid; done"
