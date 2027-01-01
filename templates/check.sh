#!/usr/bin/env bash
# Makes a plugin from templates/plugin as an author would: outside this repository, under the name `clips`, with
# bd.plugin from Git. Locks, checks, lints, tests and builds it, looks at the built file's imports and exports, and
# sees that a test that asks for a page without a written answer shows that request.
#
#   templates/check.sh     needs blood, git, node, clang and wasm-ld
#
# Exit: 0 all passed, 1 a step failed, 2 could not run.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
for tool in blood git node "${BLOOD_WASM_LD:-wasm-ld}"; do
    command -v "$tool" >/dev/null || { echo "plugin template: $tool is not installed" >&2; exit 2; }
done
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# Only for this test: the SDK comes from a folder here and not from https.
export BLOOD_TOOLCHAIN=local BLOOD_PKG_ALLOW_LOCAL=1

# The packages as they are now, committed or not.
git clone -q --no-hardlinks "$root" "$tmp/sdk"
rm -rf "$tmp/sdk/pkg/plugin" "$tmp/sdk/pkg/consent"
cp -r "$root/pkg/plugin" "$root/pkg/consent" "$tmp/sdk/pkg/"
cp "$root/workspace.blood" "$tmp/sdk/"
git -C "$tmp/sdk" add .
git -C "$tmp/sdk" -c user.name=check -c user.email=check@example.invalid commit -q --allow-empty -m sdk
rev=$(git -C "$tmp/sdk" rev-parse HEAD)

# What `bdownloader plugin new clips` is to do: the name, and the commit of the SDK.
cp -r "$root/templates/plugin" "$tmp/clips"
cd "$tmp/clips"
grep -q 'rev: "SDK_COMMIT"' package.blood || { echo "FAIL package.blood has no SDK_COMMIT to fill in"; exit 1; }
sed -i.old -e "s/videos/clips/g" -e "s/Videos/Clips/g" -e "s/SDK_COMMIT/$rev/" \
    -e "s|https://github.com/gamesbrainiac/bdownloader\"|file://$tmp/sdk\"|" ./*.blood README.md
rm ./*.old
if grep -ri videos .; then echo "FAIL the old name is left"; exit 1; fi

run() {
    "$@" >"$tmp/log" 2>&1 || { cat "$tmp/log"; echo "FAIL $*"; exit 1; }
    echo "ok   $*"
}
run blood pkg lock
run blood check
run blood lint
run blood test
grep -q 'passed=3 failed=0 ' "$tmp/log" || { cat "$tmp/log"; echo "FAIL the three tests did not run"; exit 1; }
# The app's engine has no SIMD.
run env BLOOD_CPU=-mno-simd128 blood build clips --target wasm32-unknown-unknown --emit cdylib --opt s -o clips.wasm

cat >"$tmp/file.mjs" <<'J'
import { readFileSync } from 'node:fs';
const module = new WebAssembly.Module(readFileSync(process.argv[2]));
const imports = WebAssembly.Module.imports(module);
if (imports.length) throw new Error(`it imports ${JSON.stringify(imports)}`);
const exports = WebAssembly.Module.exports(module).map((e) => e.name);
const missing = ['bd_sdk', 'bd_manifest', 'bd_step'].filter((name) => !exports.includes(name));
if (missing.length) throw new Error(`it does not export ${missing}`);
J
run node "$tmp/file.mjs" clips.wasm

# An author's mistake: a request that the test has no answer for.
cat >>lib_tests.blood <<'B'

test "no written answer" {
    let _ = run([bd.plugin.reply("GET https://clips.test/watch/2", 200, "")])?
}
B
if blood test >"$tmp/log" 2>&1; then cat "$tmp/log"; echo "FAIL a test without the written answer passed"; exit 1; fi
for line in 'made:    GET https://clips.test/watch/1' 'written: GET https://clips.test/watch/2'; do
    grep -qF "$line" "$tmp/log" || { cat "$tmp/log"; echo "FAIL the failed test does not show: $line"; exit 1; }
done
echo "ok   a test without the written answer fails and shows the request"
grep -A3 'the plugin made' "$tmp/log"
