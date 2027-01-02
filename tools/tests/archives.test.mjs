// The scenarios of "Archives". A Haemoglobin step can neither read a built file nor open a container, so they
// are tested here, on the scripts that build and check the releases. The real runs are packaging/app/build,
// packaging/linux.sh and packaging/test-app.sh, which installers.yml runs; they need Docker.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { partsOf, unnamedCrates } from '../../packaging/app/licences.mjs';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const packaging = join(repo, 'packaging');

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'bd-archives-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function file(path, text) {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, text);
  return path;
}

// A licences folder as packaging/app/build writes it.
function licences(dir, names = ['bdownloader.txt', 'curl']) {
  for (const name of names) file(join(dir, name), 'terms');
  file(join(dir, 'bundled.txt'), 'bDownloader\tbdownloader.txt\ncurl\tcurl\n');
  return dir;
}

// Builds the .app of macOS without macOS's tools, which is the same gathering and the same check as for a release.
function archive(dir, program, licenses) {
  return spawnSync('bash', [join(packaging, 'macos.sh'), program, '1.2.3', join(dir, 'out')], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, BD_DRY_RUN: '1', BD_LICENSES: licenses },
  });
}

test('[distribution] Licences are complete', (t) => {
  const dir = scratch(t);
  const program = file(join(dir, 'program'), 'a program');
  const complete = archive(dir, program, licences(join(dir, 'complete')));
  assert.equal(complete.status, 0, complete.stderr);

  // A licence that the list names is not there.
  const short = licences(join(dir, 'short'), ['bdownloader.txt']);
  const refused = archive(dir, program, short);
  assert.equal(refused.status, 1, refused.stdout);
  assert.match(refused.stderr, /the licence of curl is missing: curl/);
  // Nothing says what is bundled, or libcurl is not in it.
  const none = join(dir, 'none');
  file(join(none, 'curl'), 'terms');
  assert.match(archive(dir, program, none).stderr, /no list of what is bundled/);
  file(join(none, 'bundled.txt'), 'bDownloader\tcurl\n');
  assert.match(archive(dir, program, none).stderr, /libcurl is not in the list/);

  // What is bundled is read from the packages: every one of the app's has a known licence today.
  for (const system of ['linux', 'macos']) {
    const { parts, problems } = partsOf(repo, system);
    assert.deepEqual(problems, []);
    for (const part of ['bd.app', 'ui', 'http', 'Public Suffix List', 'WebAssembly Micro Runtime']) assert.ok(parts.has(part), part);
  }
  // A new package or library without one stops the build, and so does a new crate in wgpu-native.
  const ws = join(dir, 'ws');
  file(join(ws, 'apps/a/package.blood'), 'Package {\n name: "bd.app"\n deps: [ Dep { name: "odd" } ]\n ffi: Ffi { common: Link { libs: ["secretsauce"] } }\n}\n');
  file(join(ws, 'package.lock'), 'Lock { deps: [ LockedDep {\n name: "odd"\n url: "https://example.test/odd.git"\n } ] }\n');
  const { problems } = partsOf(ws, 'linux');
  assert.ok(problems.some((p) => p.includes('odd from https://example.test/odd.git')), problems.join());
  assert.ok(problems.some((p) => p.includes('secretsauce')), problems.join());
  const notice = readFileSync(join(packaging, 'app/licences/wgpu-native.txt'), 'utf8');
  assert.deepEqual(unnamedCrates(['naga-0123456789abcdef.naga.o', 'newcrate-0123456789abcdef.o'], notice), ['newcrate']);
});

test('[distribution] Test parts are left out', (t) => {
  const dir = scratch(t);
  const complete = licences(join(dir, 'licenses'));
  const clean = archive(dir, file(join(dir, 'clean'), 'a program'), complete);
  assert.equal(clean.status, 0, clean.stderr);
  // What the program holds when the fake host's plugin is built in: its manifest names the host.
  const withPlugin = archive(dir, file(join(dir, 'with'), '\0\x01https://fakehost.test\0'), complete);
  assert.equal(withPlugin.status, 1, withPlugin.stdout);
  assert.match(withPlugin.stderr, /a test part is inside: .*bdownloader/);
  // The fake host itself, as a file.
  file(join(complete, 'fakehost'), 'x');
  const withHost = archive(dir, join(dir, 'clean'), complete);
  assert.equal(withHost.status, 1, withHost.stdout);
  assert.match(withHost.stderr, /a test part is in it/);
});

// Plays Docker for packaging/test-app.sh, as tools/privacy's test does for its harness.
const DOCKER = `#!/bin/sh
echo "$*" >>"$LOG"
case "$*" in
    *app-command*) echo /usr/bin/bdownloader ;;
    *"xdotool search"*) echo 123 ;;
    *"/sha256/"*) echo "$WANT" ;;
    *"sha256sum 2>/dev/null"*) echo "$GOT  -" ;;
esac
`;

test('[distribution] Runs on an empty system', (t) => {
  const dir = scratch(t);
  const bin = join(dir, 'bin');
  chmodSync(file(join(bin, 'docker'), DOCKER), 0o755);
  chmodSync(file(join(bin, 'sleep'), '#!/bin/sh\n'), 0o755);
  const host = file(join(dir, 'fakehost'), '');
  const run = (want, got) => {
    const log = file(join(dir, 'log'), '');
    const result = spawnSync('bash', [join(packaging, 'test-app.sh'), dir, join(dir, 'scratch')], {
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH}`, LOG: log, WANT: want, GOT: got, FAKEHOST_BIN: host,
        BD_CASES: 'ubuntu:22.04 tar.gz',
      },
    });
    return { ...result, calls: readFileSync(log, 'utf8').split('\n') };
  };
  const good = run('a'.repeat(64), 'a'.repeat(64));
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.stdout, /downloads a file from the fake host/);
  // It starts from the distribution's own image, and the app then runs in what only the installation made of it,
  // on a network without a way out.
  const call = (start) => good.calls.find((c) => c.startsWith(start));
  assert.match(good.calls.find((c) => c.includes('bash /install.sh tar.gz')), /ubuntu:22\.04 bash/);
  assert.match(call('network create'), /--internal/);
  assert.match(good.calls.find((c) => c.includes('-app --network')), /-installed sleep/);
  const added = good.calls.findIndex((c) => c.includes("add 'http://direct.test:8080/files/3000000/first.bin'"));
  assert.ok(added >= 0 && good.calls.findIndex((c) => /bdownloader start$/.test(c)) > added, 'it is added and then started');

  const bad = run('a'.repeat(64), 'b'.repeat(64));
  assert.equal(bad.status, 1, bad.stdout);
  assert.match(bad.stderr, /not there, or differs/);
});
