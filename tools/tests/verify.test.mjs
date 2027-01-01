// Tests for scripts/verify. The runner is tested with fixture lists of checks, never with the real
// list (that would run these tests again). Docker is a fake on PATH, so they also pass in the image.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkImage } from '../image.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'bd-verify-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function fake(dir, name, script) {
  writeFileSync(join(dir, name), `#!/bin/sh\n${script}\n`);
  chmodSync(join(dir, name), 0o755);
}

function verify(args, { bin, env = {} } = {}) {
  const path = bin ? `${bin}${delimiter}${process.env.PATH}` : process.env.PATH;
  const r = spawnSync(join(root, 'scripts', 'verify'), args, {
    env: { ...process.env, ...env, PATH: path },
    encoding: 'utf8',
  });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

function fixture(dir, checks) {
  const path = join(dir, 'checks.json');
  writeFileSync(path, JSON.stringify(checks.map(([name, script]) => ({ name, command: ['sh', '-c', script] }))));
  return path;
}

// A fake Docker that records each call. `run` of the verify script runs it here instead.
function fakeDocker(dir, { info = 0 } = {}) {
  const log = join(dir, 'docker.log');
  fake(
    dir,
    'docker',
    `printf '%s\\n' "$*" >>'${log}'
case $1 in
    info) exit ${info} ;;
    run)
        while [ $# -gt 0 ] && [ "$1" != ./scripts/verify ]; do shift; done
        [ $# -gt 0 ] || exit 0
        cd '${root}' && exec "$@" ;;
esac`,
  );
  return () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);
}

test('[dev-workflow] Everything passes', (t) => {
  const dir = scratch(t);
  const checks = fixture(dir, [['first', 'true'], ['second', 'true']]);
  const r = verify(['--checks', checks]);
  assert.equal(r.status, 0, r.err);
  assert.match(r.out, /ok\s+first \(\d+\.\ds\)\nok\s+second \(\d+\.\ds\)\nverify: all 2 checks passed/);

  // The package access check comes before anything that builds or runs Blood code: a package
  // could otherwise give itself file access and have `blood test` run it before the refusal.
  const names = verify(['--list']).out.trim().split('\n');
  assert.deepEqual(names.slice(0, 2), ['toolchain', 'package access']);
});

test('[dev-workflow] A check fails', (t) => {
  const dir = scratch(t);
  const later = join(dir, 'later-ran');
  const checks = fixture(dir, [['first', 'true'], ['broken', 'exit 1'], ['later', `touch '${later}'`]]);
  const r = verify(['--checks', checks]);
  assert.equal(r.status, 1);
  assert.match(r.err, /FAILED at broken/);
  assert.equal(existsSync(later), false);
  assert.doesNotMatch(r.out, /==> later/);
});

test('[dev-workflow] Wrong Blood version', (t) => {
  const dir = scratch(t);
  fake(dir, 'blood', 'echo "blood 0.0.1 (#0)"');
  const pinned = /toolchain:\s*"([^"]+)"/.exec(readFileSync(join(root, 'workspace.blood'), 'utf8'))[1];
  const r = verify([], { bin: dir });
  assert.equal(r.status, 1);
  assert.match(r.err, /FAILED at toolchain/);
  assert.ok(r.err.includes('0.0.1') && r.err.includes(pinned), r.err);
  assert.doesNotMatch(r.out, /==> package access/);
});

test('[dev-workflow] Same result in the container', (t) => {
  const dir = scratch(t);
  const calls = fakeDocker(dir);
  const ca = join(dir, 'ca.crt');
  writeFileSync(ca, 'not a real bundle\n');
  const env = { TYPESAFE_API_KEY: 'must-stay-here', HTTPS_PROXY: '', https_proxy: '', BUILD_CA_FILE: ca };

  const host = verify(['--list']);
  const inside = verify(['--docker', '--list'], { bin: dir, env });
  assert.equal(inside.status, 0, inside.err);
  assert.equal(inside.out, host.out);
  assert.equal(host.out.split('\n')[0], 'toolchain');

  const run = calls().at(-1);
  assert.match(run, /^run .* bdownloader-dev \.\/scripts\/verify --list$/);
  assert.ok(run.includes(`-v ${root}:/work `), run);
  assert.ok(run.includes(`--user ${process.getuid()}:${process.getgid()} `), run);
  const sum = spawnSync('cksum', { input: root, encoding: 'utf8' }).stdout.split(' ')[0];
  assert.match(run, new RegExp(`-v bdownloader-cache-\\d+-${sum}:/home/dev/\\.cache`), 'a cache for this checkout only');
  assert.ok(run.includes(`-v ${ca}:/run/host-ca.crt:ro`), run);
  assert.doesNotMatch(calls().join('\n'), /TYPESAFE|must-stay-here|PROXY|--network host/i);

  // With a proxy on the loopback, it is passed on by name and the host network is used.
  verify(['--docker', '--list'], { bin: dir, env: { ...env, HTTPS_PROXY: 'http://127.0.0.1:9' } });
  assert.match(calls().at(-1), /--network host .*-e HTTPS_PROXY /);
  assert.doesNotMatch(calls().at(-1), /127\.0\.0\.1:9|TYPESAFE/);
});

test('[dev-workflow] Docker is not running', (t) => {
  const dir = scratch(t);
  const calls = fakeDocker(dir, { info: 1 });
  const r = verify(['--docker'], { bin: dir });
  assert.equal(r.status, 2);
  assert.match(r.err, /Docker is not running/);
  assert.deepEqual(calls(), ['info']);
});

// Each finished phase stays strict: from its gate on, a scenario of it without a test fails verify.
test('trace runs strict for the finished phases', (t) => {
  const dir = scratch(t);
  const log = join(dir, 'node.log');
  const pinned = /toolchain:\s*"([^"]+)"/.exec(readFileSync(join(root, 'workspace.blood'), 'utf8'))[1];
  // Every tool is a fake, so that the real list of checks runs without building or testing anything.
  fake(dir, 'blood', `case $1 in --version) echo "blood ${pinned}" ;; test) echo '{"ok":true,"refusals":[],"choices":[]}' ;; esac`);
  for (const name of ['haemo', 'openspec', 'boardy']) fake(dir, name, 'exit 0');
  fake(
    dir,
    'node',
    `case $1 in */verify-checks.mjs) exec '${process.execPath}' "$@" ;; esac
printf '%s\\n' "$*" >>'${log}'`,
  );
  const r = verify([], { bin: dir });
  assert.equal(r.status, 0, r.err);
  assert.match(readFileSync(log, 'utf8'), /^tools\/trace\.mjs --strict phase-1-foundation --strict phase-2-engine --strict phase-3-link-grabber --strict phase-4-accounts-plugins --strict phase-5-extraction-import$/m);
});

test('[dev-workflow] Image inputs are pinned', (t) => {
  assert.deepEqual(checkImage(root), []);

  const original = readFileSync(join(root, 'docker', 'Dockerfile'), 'utf8');
  const dir = scratch(t);
  cpSync(join(root, 'docker'), join(dir, 'docker'), { recursive: true });
  const broken = (from, to) => {
    assert.match(original, from);
    writeFileSync(join(dir, 'docker', 'Dockerfile'), original.replace(from, to));
    return checkImage(dir).join('\n');
  };

  assert.match(broken(/ubuntu:24\.04@sha256:[0-9a-f]{64}/, 'ubuntu:24.04'), /image without a digest: ubuntu/);
  assert.match(broken(/(gitleaks:v[\d.]+)@sha256:[0-9a-f]{64}/, '$1'), /image without a digest/);
  assert.match(broken(/version=0\.0\.30/, 'version=latest'), /without an exact version.*blood/);
  assert.match(broken(/sum=[0-9a-f]{64}/, 'sum='), /without a SHA-256 checksum.*blood/);
  assert.match(broken(/^echo "\$sum {2}\/tmp\/node.*$/m, ''), /without a SHA-256 checksum.*node/);
  assert.match(broken(/commit=[0-9a-f]{40}/, 'commit=main'), /40-character commit/);
  assert.match(broken(/npm ci /, 'npm install '), /cannot be checked/);

  writeFileSync(join(dir, 'docker', 'Dockerfile'), original);
  const lock = join(dir, 'docker', 'npm', 'package-lock.json');
  writeFileSync(lock, readFileSync(lock, 'utf8').replace(/"integrity": "sha512-[^"]*",?/, ''));
  assert.match(checkImage(dir).join('\n'), /has no integrity hash/);
});

test('a blood that gave way to another is run again, a few times, and no other failure is', (t) => {
  const dir = scratch(t);
  const log = join(dir, 'runs');
  const checks = join(dir, 'checks.json');
  writeFileSync(checks, JSON.stringify([{ name: 'check', command: ['blood', 'check'] }]));
  const gaveWay = 'error: source was superseded by a newer owner';
  const attempt = (failures, says) => {
    rmSync(log, { force: true });
    fake(dir, 'blood', `echo run >>'${log}'
[ "$(wc -l <'${log}')" -gt ${failures} ] && exit 0
printf '%s\\n' '${says}' >&2
exit 2`);
    const r = verify(['--checks', checks], { bin: dir });
    return [r.status, readFileSync(log, 'utf8').trim().split('\n').length];
  };
  assert.deepEqual(attempt(2, gaveWay), [0, 3]);
  assert.deepEqual(attempt(2, `${gaveWay} (pid 42, load)`), [0, 3]);
  assert.deepEqual(attempt(1000, gaveWay), [1, 5]);
  assert.deepEqual(attempt(1, 'error: type mismatch'), [1, 1]);
  assert.deepEqual(attempt(1, `a.blood:1:1: error: type mismatch\n${gaveWay}`), [1, 1]);
});
