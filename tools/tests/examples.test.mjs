// The code in the tutorial and the guide for authors of plugins. Needs Blood, Clang and wasm-ld.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { packages, problems } from '../examples.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const pages = ['docs/plugins/tutorial.md', 'docs/plugins/guide.md'];

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'examples-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function blood(...args) {
  const env = { ...process.env, BLOOD_TOOLCHAIN: 'local', BLOOD_TOOLCHAIN_AUTO: '0', BLOOD_CPU: '-mno-simd128' };
  const done = spawnSync('blood', args, { cwd: root, env, encoding: 'utf8', maxBuffer: 1 << 26 });
  assert.equal(done.status, 0, `blood ${args.join(' ')}\n${done.stdout}${done.stderr}`);
  return done.stdout + done.stderr;
}

test('[plugin-sdk] Examples work', (t) => {
  for (const page of pages) assert.deepEqual(problems(root, page), []);

  const out = scratch(t);
  for (const folder of new Set(pages.flatMap((page) => packages(root, page)))) {
    const tested = /passed=(\d+) failed=0 /.exec(blood('test', folder));
    assert.ok(Number(tested?.[1]) > 0, `${folder} has no tests`);
    const name = basename(folder);
    const file = join(out, `${name}.wasm`);
    blood('build', name, '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '--opt', 's', '-o', file);
  }
});

test('code that is not in a tested package is found', (t) => {
  const dir = scratch(t);
  mkdirSync(join(dir, 'examples', 'one'), { recursive: true });
  writeFileSync(join(dir, 'examples', 'one', 'lib.blood'), 'fn a() {\n    first()\n    second()\n}\n');
  const check = (...lines) => {
    writeFileSync(join(dir, 'page.md'), `${lines.join('\n')}\n`);
    return problems(dir, 'page.md');
  };
  const from = '<!-- example: examples/one/lib.blood -->';
  assert.deepEqual(check(from, '```blood', 'first()', 'second()', '```', '```sh', 'ls', '```'), []);
  assert.deepEqual(packages(dir, 'page.md'), ['examples/one']);

  assert.match(check(from, '```blood', 'first()', 'third()', '```')[0], /^page\.md:2: this code is not in /);
  assert.match(check(from, '```blood', 'first()', '    second()', '```')[0], /is not in/);
  assert.match(check('```blood', 'first()', '```')[0], /^page\.md:1: no line before it/);
  assert.match(check(from.replace('one', 'two'), '```blood', 'first()', '```')[0], /there is no examples\/two/);
  assert.match(check('```', 'first()', '```')[0], /is not one of blood/);
  assert.match(check(from, '```blood', '```')[0], /is empty/);
  assert.match(check(from, '```blood', 'first()')[0], /has no end/);
});
