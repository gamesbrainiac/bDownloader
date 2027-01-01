// Tests for the commit guardrails. Every test works in its own temporary Git repository.
// Key-like text is built at run time so that none is ever committed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

const hex = (n) => 'a1b2c3d4e5f6'.repeat(12).slice(0, n);
const typesafeKey = () => ['apikey', hex(36), hex(64)].join('_');
const randomValue = () => ['q7Rk2vXz', '9LmTb4Wc', 'Hj6Ys1Nd'].join('');
const privateKey = () => {
  const edge = (word) => `-----${word} ${'PRIVATE'} KEY-----`;
  return `${edge('BEGIN')}\n${'MIIEvQIBADANBg'.repeat(4)}\n${edge('END')}\n`;
};

function repo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'bd-hooks-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  Object.assign(env, {
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
  });
  const run = (cmd, args) => spawnSync(cmd, args, { cwd: dir, env, encoding: 'utf8' });
  const git = (...args) => run('git', args);
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const stage = (path, text) => {
    write(path, text);
    assert.equal(git('add', '--', path).status, 0);
  };
  const commit = (message = 'feat: change') => {
    const r = git('commit', '-m', message);
    return { status: r.status, output: r.stdout + r.stderr };
  };
  const scan = (...args) => {
    const r = run('node', ['tools/secrets.mjs', ...args]);
    return { status: r.status, output: r.stdout + r.stderr };
  };

  assert.equal(git('init', '-q', '-b', 'main').status, 0);
  for (const path of ['.githooks', 'tools/secrets.mjs', 'scripts/install-hooks']) {
    cpSync(join(root, path), join(dir, path), { recursive: true });
  }
  const installed = run('./scripts/install-hooks', []);
  assert.equal(installed.status, 0, installed.stderr);
  return { dir, env, run, git, write, stage, commit, scan };
}

const refused = (result) => assert.notEqual(result.status, 0, result.output);
const accepted = (result) => assert.equal(result.status, 0, result.output);

test('[dev-workflow] Secret in a commit', (t) => {
  const r = repo(t);
  const key = typesafeKey();
  r.stage('config/settings.txt', `first line\nkey: ${key}\n`);
  const result = r.commit();
  refused(result);
  assert.match(result.output, /config\/settings\.txt:2: typesafe-api-key/);
  assert.ok(!result.output.includes(key.slice(7, 43)), 'the key must not be shown');
  assert.notEqual(r.git('rev-parse', '--verify', '-q', 'HEAD').status, 0, 'nothing was committed');
});

test('[dev-workflow] Malformed commit message', (t) => {
  const r = repo(t);
  r.stage('a.txt', 'a\n');
  const result = r.commit('stuff');
  refused(result);
  assert.match(result.output, /<type>\(<scope>\): <description>/);
});

test('[dev-workflow] Unformatted code', (t) => {
  const r = repo(t);
  r.stage('src/bad.blood', 'pub fn f() -> i64 {\n\t1 \n}\n');
  const result = r.commit();
  refused(result);
  assert.match(result.output, /src\/bad\.blood/);
});

test('commit messages: conventional types, merges and reverts pass', (t) => {
  const r = repo(t);
  const good = [
    'feat: add queue',
    'fix(net): retry on reset',
    'refactor(store)!: new layout',
    'docs: explain hooks',
    'Merge branch \'topic\'',
    'Revert "feat: add queue"',
  ];
  good.forEach((message, i) => {
    r.stage(`f${i}.txt`, `${i}\n`);
    accepted(r.commit(message));
  });
  r.stage('last.txt', 'x\n');
  for (const message of ['feat:no space', 'feature: wrong type', 'feat: ', 'Feat: capital']) {
    refused(r.commit(message));
  }
});

test('formatting is judged on the staged content, not the working tree', (t) => {
  const r = repo(t);
  r.stage('a.blood', 'pub fn a() -> i64 { 1 }   \n');
  r.write('a.blood', 'pub fn a() -> i64 { 1 }\n');
  refused(r.commit());
  r.stage('a.blood', 'pub fn a() -> i64 { 1 }\n');
  r.write('a.blood', 'pub fn a() -> i64 { 1 }   \n');
  accepted(r.commit());
});

test('formatting: CRLF, a missing final newline and a blank line at the end are refused', (t) => {
  const r = repo(t);
  for (const [i, text] of ['a\r\n', 'a', 'a\n\n'].entries()) {
    r.stage(`n${i} x.blood`, text);
    const result = r.commit();
    refused(result);
    assert.match(result.output, new RegExp(`n${i} x\\.blood`));
    r.git('rm', '-q', '--cached', `n${i} x.blood`);
  }
});

test('secrets are judged on the staged content, not the working tree', (t) => {
  const r = repo(t);
  r.stage('a.txt', `${typesafeKey()}\n`);
  r.write('a.txt', 'clean\n');
  refused(r.commit());
  r.stage('a.txt', 'clean\n');
  r.write('a.txt', `${typesafeKey()}\n`);
  accepted(r.commit());
});

test('every secret rule reports file, line and rule, and never the secret', (t) => {
  const r = repo(t);
  const secrets = {
    'typesafe-api-key': typesafeKey(),
    'github-token': `ghp_${hex(36)}`,
    'aws-access-key-id': `AKIA${'Q7'.repeat(8)}`,
    'private-key': privateKey(),
    'generic-secret': `password = "${randomValue()}"`,
  };
  for (const [rule, text] of Object.entries(secrets)) r.write(`${rule}.txt`, `ok\n${text}\n`);
  const result = r.scan('--all');
  assert.equal(result.status, 1, result.output);
  for (const [rule, text] of Object.entries(secrets)) {
    assert.match(result.output, new RegExp(`^${rule}\\.txt:2: ${rule}$`, 'm'));
    const body = rule === 'private-key' ? text.split('\n')[1] : text.slice(-20, -1);
    assert.ok(!result.output.includes(body), `${rule} was shown`);
  }
});

test('generic rule: names in JSON and env files are found, ordinary text is not', (t) => {
  const r = repo(t);
  r.write('a.json', `{"client_secret": "${randomValue()}"}\n`);
  r.write('.env.sample', `API_TOKEN=${randomValue()}\n`);
  const found = r.scan('--all');
  assert.match(found.output, /^a\.json:1: generic-secret$/m);
  assert.match(found.output, /^\.env\.sample:1: generic-secret$/m);
  r.write('a.json', '{"password": "enter your password here"}\n');
  r.write('.env.sample', 'API_TOKEN=${API_TOKEN}\n');
  r.write('b.js', 'const token = "xxxxxxxxxxxxxxxxxxxxxxxx";\nconst t = { tokenKind: "identifier_or_keyword" };\n');
  r.write('c.md', '-----BEGIN PRIVATE KEY----- is how a PEM file starts.\n');
  accepted(r.scan('--all'));
});

test('the allow comment needs a reason and only covers the generic rule', (t) => {
  const r = repo(t);
  const line = `token = "${randomValue()}"`;
  r.write('a.txt', `${line} // secret-scan: allow fake value for the parser test\n`);
  accepted(r.scan('--all'));
  r.write('a.txt', `${line} // secret-scan: allow\n`);
  assert.equal(r.scan('--all').status, 1);
  r.write('a.txt', `${line} /* secret-scan: allow */\n`);
  assert.equal(r.scan('--all').status, 1);
  r.write('a.txt', `${typesafeKey()} # secret-scan: allow because I say so\n`);
  assert.equal(r.scan('--all').status, 1);
});

test('--all skips ignored files, follows no symlinks and works without Git', (t) => {
  const r = repo(t);
  r.write('.gitignore', '.env\n');
  r.write('.env', `${typesafeKey()}\n`);
  symlinkSync('nowhere', join(r.dir, 'dangling'));
  accepted(r.scan('--all'));
  rmSync(join(r.dir, '.git'), { recursive: true });
  const result = r.scan('--all');
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /^\.env:1: typesafe-api-key$/m);
});

test('lint runs on an export of the index when the workspace has Blood sources', (t) => {
  const r = repo(t);
  const bin = join(r.dir, '.git', 'fake-bin');
  r.write('.git/fake-bin/blood', '#!/bin/sh\n[ "$1" = lint ] && grep -q BROKEN a.blood && exit 1\nexit 0\n');
  chmodSync(join(bin, 'blood'), 0o755);
  r.env.PATH = `${bin}${delimiter}${r.env.PATH}`;
  r.stage('workspace.blood', 'Workspace {}\n');
  r.stage('a.blood', '// BROKEN\n');
  r.write('a.blood', '// fixed\n');
  const result = r.commit();
  refused(result);
  assert.match(result.output, /blood lint/);
  r.stage('a.blood', '// fixed\n');
  r.write('a.blood', '// BROKEN\n');
  accepted(r.commit());
});

test('format and lint leave out the copy of Blood\'s ui, and lint takes every other folder with sources', (t) => {
  const r = repo(t);
  const bin = join(r.dir, '.git', 'fake-bin');
  const seen = join(r.dir, '.git', 'linted');
  r.write('.git/fake-bin/blood', `#!/bin/sh\necho "$*" >"${seen}"\n`);
  chmodSync(join(bin, 'blood'), 0o755);
  r.env.PATH = `${bin}${delimiter}${r.env.PATH}`;
  r.stage('workspace.blood', 'Workspace {}\n');
  r.stage('third_party/blood-ui/src/ui/a.blood', 'not ours \n');
  r.stage('third_party/b.txt', 'b\n');
  r.stage('new/b.blood', '// ours\n');
  r.stage('site/c.txt', 'c\n');
  accepted(r.commit());
  assert.equal(readFileSync(seen, 'utf8'), 'lint new\n');
  const all = () => r.run('sh', ['.githooks/format', '--all']).status;
  assert.equal(all(), 0);
  r.write('third_party/d.blood', 'bad \n');
  assert.equal(all(), 1, 'only the copy itself is left out');
});

test('pre-push runs verify in Docker, the privacy, website and side tests and the check of blood-ui, and passes on their results', (t) => {
  const r = repo(t);
  const remote = join(r.dir, '.git', 'remote.git');
  assert.equal(r.git('init', '-q', '--bare', remote).status, 0);
  r.stage('a.txt', 'a\n');
  accepted(r.commit());
  const script = (name, code, path = `scripts/${name}`) => {
    r.write(path, `#!/bin/sh\necho "ran ${name} $*"\nexit ${code}\n`);
    chmodSync(join(r.dir, path), 0o755);
  };
  const push = (verify, privacy, website, bloodUi, side) => {
    script('blood-ui', bloodUi, 'third_party/blood-ui/apply');
    script('verify', verify);
    script('privacy-test', privacy);
    script('website-test', website);
    script('side-test', side);
    const pushed = r.git('push', remote, 'main');
    return { status: pushed.status, output: pushed.stdout + pushed.stderr };
  };
  for (const codes of [[1, 0, 0, 0, 0], [0, 1, 0, 0, 0], [0, 0, 1, 0, 0], [0, 0, 0, 1, 0], [0, 0, 0, 0, 1]]) {
    const failing = push(...codes);
    refused(failing);
    assert.match(failing.output, /ran verify --docker/);
    assert.match(failing.output, /ran privacy-test/);
    assert.match(failing.output, /ran website-test/);
    assert.match(failing.output, /ran blood-ui --check/);
    assert.match(failing.output, /ran side-test/);
  }
  accepted(push(0, 0, 0, 0, 0));
});
