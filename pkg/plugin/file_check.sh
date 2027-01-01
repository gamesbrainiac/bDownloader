#!/usr/bin/env bash
# Makes the sample plugin as an author would: in a package of its own outside this repository, with bd.plugin from
# Git. Checks, tests and builds it, then calls the finished file's three exports.
#
#   pkg/plugin/file_check.sh [OUT]     needs blood, git, node, clang and wasm-ld; OUT keeps the file
#
# Exit: 0 all passed, 1 a step failed, 2 could not run.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
for tool in blood git node "${BLOOD_WASM_LD:-wasm-ld}"; do
    command -v "$tool" >/dev/null || { echo "plugin file: $tool is not installed" >&2; exit 2; }
done
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# Only for this test: from https, a package may have dependencies of its own without it.
export BLOOD_TOOLCHAIN=local BLOOD_PKG_ALLOW_LOCAL=1

# The packages as they are now, committed or not.
git clone -q --no-hardlinks "$root" "$tmp/sdk"
rm -rf "$tmp/sdk/pkg/plugin" "$tmp/sdk/pkg/consent"
cp -r "$root/pkg/plugin" "$root/pkg/consent" "$tmp/sdk/pkg/"
cp "$root/workspace.blood" "$tmp/sdk/"
mkdir "$tmp/author"
git -C "$tmp/sdk" add .
git -C "$tmp/sdk" -c user.name=check -c user.email=check@example.invalid commit -q --allow-empty -m sdk

sed 's/^namespace bd\.plugin\.sample$/namespace sample/' "$root/pkg/plugin/sample_tests.blood" >"$tmp/author/lib.blood"
cat >>"$tmp/author/lib.blood" <<'B'

@export("bd_sdk")
pub fn file_sdk() -> u32 { bd.plugin.file_sdk() }

@export("bd_manifest")
pub fn file_manifest(mut out: [u8]) -> i64 { bd.plugin.file_manifest(MANIFEST, "1.0", "Ann", mut out) }

@export("bd_step")
pub fn file_step(call: [u8], mut out: [u8]) -> i64 { bd.plugin.file_step(step, call, mut out) }
B
cat >"$tmp/author/lib_tests.blood" <<'B'
namespace sample

test "a missing file" {
    let job = bd.plugin.Job { task: .Download { url: "https://sample.test/a" }, link: 1 }
    let script = bd.plugin.Script { replies: [bd.plugin.reply("GET https://sample.test/a", 404, "")] }
    let played = bd.plugin.play(bd.plugin.Plugin { manifest: MANIFEST, step }, job, script)?
    assert played.outcome == .Failed { reason: .Gone }
}
B
cat >"$tmp/author/package.blood" <<P
Package {
    name: "sample"
    caps: []
    ffi: Ffi { symbols: ["bd_sdk", "bd_manifest", "bd_step"] }
    deps: [
        Dep { name: "bd.plugin", source: .Git { url: "file://$tmp/sdk", rev: "$(git -C "$tmp/sdk" rev-parse HEAD)", path: "pkg/plugin" }, caps: [] }
    ]
}
P
cd "$tmp/author"
run() {
    "$@" >"$tmp/log" 2>&1 || { cat "$tmp/log"; echo "FAIL $*"; exit 1; }
    echo "ok   $*"
}
run blood pkg lock
run blood check
run blood lint
run blood test
grep -q 'passed=1 ' "$tmp/log" || { cat "$tmp/log"; echo "FAIL the author's test did not run"; exit 1; }
# The app's engine has no SIMD.
run env BLOOD_CPU=-mno-simd128 blood build sample --target wasm32-unknown-unknown --emit cdylib --opt s -o sample.wasm

cat >"$tmp/call.mjs" <<'J'
import { readFileSync } from 'node:fs';
const module = new WebAssembly.Module(readFileSync(process.argv[2]));
const imports = WebAssembly.Module.imports(module);
if (imports.length) throw new Error(`it imports ${JSON.stringify(imports)}`);
const e = new WebAssembly.Instance(module, {}).exports;
e.__wasm_call_ctors?.();
const room = 262144;
const out = e.blood_alloc(room, 16) >>> 0;
const text = (length) => JSON.parse(Buffer.from(e.memory.buffer, out, Number(length)).toString());
const manifest = text(e.bd_manifest(out, room));
const call = Buffer.from(JSON.stringify({ task: { Download: { url: 'https://sample.test/a' } }, event: 'Start', then: '', secrets: [] }));
const at = e.blood_alloc(call.length, 16) >>> 0;
new Uint8Array(e.memory.buffer).set(call, at);
const step = text(e.bd_step(at, call.length, out, room));
if (e.bd_sdk() !== 65536) throw new Error(`bd_sdk gives ${e.bd_sdk()}`);
if (manifest.author !== 'Ann' || manifest.version !== '1.0' || manifest.manifest.id !== 'sample') throw new Error(JSON.stringify(manifest));
if (step.Ask?.request.url !== 'https://sample.test/a') throw new Error(JSON.stringify(step));
J
run node "$tmp/call.mjs" sample.wasm
echo "ok   the file has $(wc -c <sample.wasm) bytes and imports nothing"
[ $# -eq 0 ] || cp sample.wasm "$1"
