#!/usr/bin/env bash
# Builds the sample plugin as a WebAssembly file, runs it from Blood in WAMR's classic interpreter, and
# attacks that with hostile files. Needs blood on PATH, clang, cmake, git and wasm-ld.
#
#   docs/findings/wasm/run.sh [DIR]      DIR keeps the sources and builds for the next run
#
# Exit: 0 if every hostile file is stopped and the plugin answers.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)
work=${1:-$(mktemp -d)}
[ $# -gt 0 ] || trap 'rm -rf "$work"' EXIT
export BLOOD_TOOLCHAIN=local

# A commit's id is the checksum of its content.
fetch() { # DIR URL COMMIT
    [ -d "$work/$1" ] && return
    git init -q "$work/$1.new"
    git -C "$work/$1.new" fetch -q --depth 1 "$2" "$3"
    git -C "$work/$1.new" -c advice.detachedHead=false checkout -q FETCH_HEAD
    mv "$work/$1.new" "$work/$1"
}
mkdir -p "$work"
fetch wamr https://github.com/bytecodealliance/wasm-micro-runtime 0fa421193212b3fb45c7f59ec53662cc2851fcc7 & a=$! # WAMR-2.4.6
fetch wabt https://github.com/WebAssembly/wabt 7860256ba3526a2018a4e4ebfed16fe5127bbf27 & b=$! # for wat2wasm only
wait "$a" && wait "$b"
if [ ! -x "$work/wabt/b/wat2wasm" ]; then
    git -C "$work/wabt" submodule update -q --init --depth 1 third_party/picosha2
    cmake -S "$work/wabt" -B "$work/wabt/b" -DBUILD_TESTS=OFF -DCMAKE_BUILD_TYPE=Release >"$work/wabt.log" 2>&1
    cmake --build "$work/wabt/b" --parallel 4 --target wat2wasm >>"$work/wabt.log" 2>&1
fi

app=$work/app
rm -rf "$app"
mkdir -p "$app/sample" "$app/engine/wamr/core" "$work/hostile"
cp -r "$root/pkg/plugin" "$app/bdplugin"
cp -r "$root/pkg/consent" "$app/consent"
cp -r "$root/pkg/worker" "$app/worker"
cp -r "$here/plugin" "$here/host" "$app"
cp "$here"/engine/* "$app/engine/" 2>/dev/null || [ -f "$app/engine/shim.c" ]
cp -r "$work/wamr/core/iwasm" "$work/wamr/core/shared" "$work"/wamr/core/*.h "$app/engine/wamr/core/"
mv "$app/bdplugin/sample_tests.blood" "$app/sample/lib.blood"
rm "$app"/bdplugin/*_tests.blood "$app"/consent/*_tests.blood "$app"/worker/*_tests.blood
echo 'Workspace { toolchain: "0.0.30", members: ["bdplugin", "consent", "engine", "host", "plugin", "sample", "worker"] }' >"$app/workspace.blood"
echo 'Package { name: "bd.plugin.sample", caps: [], deps: [Dep { name: "bd.plugin", caps: [] }] }' >"$app/sample/package.blood"

cd "$app"
build() { "$@" >"$work/build.log" 2>&1 || { cat "$work/build.log"; exit 1; }; }
# This interpreter has no SIMD.
export BLOOD_CPU=-mno-simd128
build blood build trial_plugin --target wasm32-unknown-unknown --emit cdylib --opt s -o "$work/sample.wasm"
unset BLOOD_CPU
build blood build trial_host.main --release -o "$work/host"
ls -l "$work/sample.wasm" "$work/host" | awk '{print $5, $NF}'
"$work/host" measure "$work/sample.wasm" -1 "$work/host"

"$here/hostile.sh" "$work/hostile"
for f in "$work"/hostile/*.wat; do
    check=()
    [ "$(basename "$f")" != bad-type.wat ] || check=(--no-check)
    "$work/wabt/b/wat2wasm" ${check[@]+"${check[@]}"} "$f" -o "${f%.wat}.wasm"
done
head -c 50000 "$work/sample.wasm" >"$work/hostile/cut.wasm"
echo hello >"$work/hostile/text.wasm"
: >"$work/hostile/empty.wasm"

# A limit of steps stops a loop by itself. A loop at the start is not counted, so only the app's 5 seconds
# stop it, and so it runs without the second look. "loop" also runs without a limit of steps.
bad=0
attack() { # NAME STEPS
    local said
    said=$(timeout -s KILL 20 "$work/host" attack "$work/hostile/$1.wasm" "$2" "$work/host" 2>&1) || true
    printf '%s, steps %s\n%s\n' "$1" "$2" "$said"
    if [ "$1" = control ]; then
        [ "$(grep -c ANSWERED <<<"$said")" = 2 ]
    else
        grep -qE 'app: Fault.(Crashed|NoAnswer)' <<<"$said" && ! grep -q ANSWERED <<<"$said"
    fi || { echo "    UNEXPECTED"; bad=1; }
}
for f in "$work"/hostile/*.wasm; do
    name=$(basename "$f" .wasm)
    [ "$name" = loop-at-start ] || attack "$name" 500000000
done
attack loop-at-start -1
attack loop -1
exit "$bad"
