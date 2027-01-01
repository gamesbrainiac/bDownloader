#!/usr/bin/env bash
# A plugin outside this repository, with the SDK as a package from Git: first pkg/plugin as it is, then only
# the files that an author needs. Needs blood on PATH.
#
#   docs/findings/wasm/author.sh       exit 1 if a result is not the one in ../wasm.md
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# BLOOD_PKG_ALLOW_LOCAL is for the test only: a package from https may have its own dependencies without it.
export BLOOD_TOOLCHAIN=local BLOOD_PKG_ALLOW_LOCAL=1

git clone -q --no-hardlinks "$root" "$tmp/whole"
git clone -q --no-hardlinks "$root" "$tmp/split"
(
    cd "$tmp/split"
    mkdir pkg/sdk
    cp pkg/plugin/lib.blood pkg/plugin/step.blood pkg/sdk/
    echo 'Package { name: "bd.plugin", caps: [] }' >pkg/sdk/package.blood
    git rm -rq pkg/plugin
    git add pkg/sdk
    git -c user.name=trial -c user.email=trial@example.invalid commit -qm "Only what authors need"
)

bad=0
try() { # REPOSITORY PATH WANTED-CHECK
    local dir=$tmp/author-$1 got
    mkdir "$dir"
    cat >"$dir/package.blood" <<P
Package {
    name: "videos"
    caps: []
    ffi: Ffi { symbols: ["bd_step"] }
    deps: [
        Dep { name: "bd.plugin", source: .Git { url: "file://$tmp/$1", rev: "$(git -C "$tmp/$1" rev-parse HEAD)", path: "$2" }, caps: [] }
    ]
}
P
    cat >"$dir/lib.blood" <<'B'
namespace videos

@export("bd_step")
pub fn step(call: [u8], mut out: [u8]) -> i64 {
    let asked = std.json.decode_bytes<bd.plugin.Call>(call) catch { std.json.Bad { .. } => return -1 }
    let answer: bd.plugin.Step = .Ask { request: bd.plugin.Request { url: "https://videos.test/" }, then: asked.then.clone() }
    let bytes = std.bytes.of_str(std.json.encode(answer))
    for i in 0..bytes.len() { out[i] = bytes[i] }
    bytes.len().to_i64()
}

test "asks for the page" {
    let out: Vec<u8> = Vec.filled(1000, 0)
    assert step(std.bytes.of_str(std.json.encode(bd.plugin.Call { task: .SignIn, event: .Start })), mut out) > 0
}
B
    cd "$dir"
    blood pkg lock >"$tmp/log" 2>&1 || { cat "$tmp/log"; exit 1; }
    for step in "check" "test" "build videos --target wasm32-unknown-unknown --emit cdylib --opt s -o videos.wasm"; do
        # shellcheck disable=SC2086
        if BLOOD_CPU=-mno-simd128 blood $step >"$tmp/log" 2>&1; then got=ok; else got=refused; fi
        echo "$1: blood ${step%% *}: $got"
        want=ok
        [ "${step%% *}" != check ] || want=$3
        [ "$got" = "$want" ] || { tail -n 20 "$tmp/log"; bad=1; }
    done
    echo "$1: $(grep -c LockedDep package.lock) packages in package.lock, file of $(stat -c %s videos.wasm) bytes"
}
try whole pkg/plugin refused
try split pkg/sdk ok
exit "$bad"
