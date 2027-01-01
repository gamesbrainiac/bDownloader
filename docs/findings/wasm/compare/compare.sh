#!/usr/bin/env bash
# Times the sample plugin in five builds of four engines, each called from the same C program. Run ../run.sh
# with the same DIR first. Needs clang, cmake, ninja, git, blood and, for wasmi, Rust 1.95 or later.
#
#   docs/findings/wasm/compare/compare.sh DIR
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=$(cd "$1" && pwd)
fetch() { # DIR URL COMMIT
    [ -d "$work/$1" ] && return
    git init -q "$work/$1.new"
    git -C "$work/$1.new" fetch -q --depth 1 "$2" "$3"
    git -C "$work/$1.new" -c advice.detachedHead=false checkout -q FETCH_HEAD
    mv "$work/$1.new" "$work/$1"
}
fetch wasm3 https://github.com/wasm3/wasm3 0cd38327f0c721e75172f4f1eeb55854dc0517af         # v0.9.0
fetch wasm3-main https://github.com/wasm3/wasm3 28ecb9af6d2040e474a70f7cb7f43666740141fb    # main
fetch toywasm https://github.com/yamt/toywasm 0462f000e110ad0752de67d9a256727d97c21e2d      # v76.0.0
fetch wasmi https://github.com/wasmi-labs/wasmi 73043945031ca07ab283bcad9d0d45c0c01cb4c7    # v2.0.6
out=$work/compare
mkdir -p "$out"

wamr() { # NAME FAST SIMD
    cat >"$out/$1.cmake" <<C
cmake_minimum_required(VERSION 3.14)
project(wamr C ASM)
set(WAMR_BUILD_PLATFORM linux)
set(WAMR_BUILD_TARGET X86_64)
set(WAMR_BUILD_INTERP 1)
set(WAMR_BUILD_FAST_INTERP $2)
set(WAMR_BUILD_SIMD $3)
set(WAMR_BUILD_AOT 0)
set(WAMR_BUILD_JIT 0)
set(WAMR_BUILD_LIBC_BUILTIN 0)
set(WAMR_BUILD_LIBC_WASI 0)
set(WAMR_BUILD_BULK_MEMORY 1)
set(WAMR_BUILD_REF_TYPES 1)
set(WAMR_BUILD_INSTRUCTION_METERING 1)
set(WAMR_DISABLE_HW_BOUND_CHECK 1)
set(WAMR_DISABLE_STACK_HW_BOUND_CHECK 1)
set(WAMR_ROOT_DIR $work/wamr)
include(\${WAMR_ROOT_DIR}/build-scripts/runtime_lib.cmake)
add_library(vmlib STATIC \${WAMR_RUNTIME_LIB_SOURCE})
C
    mkdir -p "$out/$1-src"
    cp "$out/$1.cmake" "$out/$1-src/CMakeLists.txt"
    cmake -G Ninja -S "$out/$1-src" -B "$out/$1-b" -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_COMPILER=clang
    ninja -j2 -C "$out/$1-b"
    clang -O2 "$here/wamr.c" "$here/main.c" -I"$work/wamr/core/iwasm/include" "$out/$1-b/libvmlib.a" -lm -lpthread -o "$out/$1"
}
wasm3() { # NAME DIR FLAGS
    local name=$1 dir=$work/$2/source files=()
    shift 2
    for c in bind code compile core env exec function info module parse validate snapshot xxh64 deterministic; do
        [ ! -f "$dir/m3_$c.c" ] || files+=("$dir/m3_$c.c")
    done
    clang -O3 -DNDEBUG -w "$@" -I"$dir" "$here/wasm3.c" "$here/main.c" "${files[@]}" -lm -o "$out/$name"
}
toywasm() {
    PATH="$work/wabt/b:$PATH" cmake -G Ninja -S "$work/toywasm" -B "$out/toywasm-b" -DCMAKE_BUILD_TYPE=Release \
        -DCMAKE_C_COMPILER=clang -DUSE_IPO=OFF -DTOYWASM_ENABLE_WASI=OFF -DTOYWASM_BUILD_UNITTEST=OFF \
        -DTOYWASM_BUILD_CLI=OFF -DBUILD_TESTING=OFF
    ninja -j2 -C "$out/toywasm-b"
    mkdir -p "$out/include"
    ln -sfn "$work/toywasm/lib" "$out/include/toywasm"
    clang -O2 -fshort-enums "$here/toywasm.c" "$here/main.c" -I"$out/include" -I"$work/toywasm/lib" \
        -I"$(dirname "$(find "$out/toywasm-b" -name toywasm_config.h | head -n 1)")" \
        "$out/toywasm-b/lib/libtoywasm-core.a" -lm -lpthread -o "$out/toywasm"
}
wasmi() {
    local include=$work/wasmi/crates/c_api/include
    (cd "$work/wasmi" && cargo build -j2 --release --locked -p wasmi_c_api --features simd)
    mkdir -p "$out/wasmi-include/wasmi"
    sed 's|#cmakedefine|// |' "$include/wasmi/conf.h.in" >"$out/wasmi-include/wasmi/conf.h"
    clang -O2 "$here/wasmi.c" "$here/main.c" -I"$out/wasmi-include" -I"$include" \
        "$work/wasmi/target/release/libwasmi.a" -lm -lpthread -ldl -s -o "$out/wasmi"
}
pids=()
wamr wamr-classic 0 0 >"$out/wamr-classic.log" 2>&1 & pids+=($!)
wamr wamr-fast 1 1 >"$out/wamr-fast.log" 2>&1 & pids+=($!)
{ wasm3 wasm3-0.9.0 wasm3 && wasm3 wasm3-main wasm3-main -DLIMITS && toywasm; } >"$out/small.log" 2>&1 & pids+=($!)
wasmi >"$out/wasmi.log" 2>&1 & pids+=($!)
for pid in "${pids[@]}"; do wait "$pid" || { tail -n 20 "$out"/*.log; exit 1; }; done

(cd "$work/app" && BLOOD_TOOLCHAIN=local blood build trial_plugin --target wasm32-unknown-unknown --emit cdylib --opt s \
    -o "$work/sample-simd.wasm" >"$out/simd.log" 2>&1) || { cat "$out/simd.log"; exit 1; }
# One after the other, so that they do not slow each other.
for engine in wamr-classic wamr-fast wasm3-0.9.0 wasm3-main toywasm wasmi; do
    for file in sample sample-simd; do
        echo "## $engine ($(stat -c %s "$out/$engine") bytes with the test program), $file"
        "$out/$engine" "$work/$file.wasm" || true # an engine without SIMD refuses sample-simd
    done
done
