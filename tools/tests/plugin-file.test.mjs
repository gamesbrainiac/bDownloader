// Plugin files of earlier SDKs, in the engine that the app ships. Needs Blood, Clang and Git, and the first time a network.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const kept = join(root, 'docker', 'pluginfiles', 'kept');
const env = { ...process.env, BLOOD_TOOLCHAIN: 'local', BLOOD_TOOLCHAIN_AUTO: '0' };

// The file of a released SDK never changes: such plugins are on users' computers. kept/README.md says how to add one.
const FILES = {
  'sdk-1.0.wasm': 'eb4c2ed5e41e843ec7028589f3950c400121857e7933c167883b48a8fb2b84b1',
};

test('the kept plugin files are the ones that were built then', () => {
  const found = readdirSync(kept).filter((name) => name.endsWith('.wasm')).sort();
  assert.deepEqual(found, Object.keys(FILES).sort());
  for (const name of found) {
    assert.equal(createHash('sha256').update(readFileSync(join(kept, name))).digest('hex'), FILES[name], name);
  }
});

test('the built hostile files belong to their source', () => {
  const folder = join(root, 'docker', 'pluginfiles');
  const hash = createHash('sha256');
  for (const name of ['hostile.c', 'build']) {
    hash.update(readFileSync(join(folder, name)));
  }
  const readme = readFileSync(join(folder, 'hostile', 'README.md'), 'utf8');
  assert.equal(/sha256sum`: ([0-9a-f]{64})$/m.exec(readme)?.[1], hash.digest('hex'), 'build them again: hostile/README.md');
  const cases = readFileSync(join(folder, 'src', 'main.blood'), 'utf8');
  for (const name of readdirSync(join(folder, 'hostile')).filter((file) => file.endsWith('.wasm'))) {
    assert.ok(cases.includes(`"${name.slice(0, -5)}"`), `${name} is not tried`);
  }
});

test('[plugin-sdk] Plugin of an earlier SDK', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'plugin-file-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const run = (file, ...args) => execFileSync(file, args, { cwd: work, env, encoding: 'utf8', stdio: 'pipe' });
  run(join(root, 'docker', 'pluginfiles', 'workspace'), work);
  run('blood', 'pkg', 'fetch');
  run('blood', 'build', 'files_check.main', '-o', 'files_check');
  const app = join(work, 'files_check');

  for (const name of Object.keys(FILES)) {
    const said = run(app, app, 'kept', join(kept, name));
    assert.match(said, /^ok   the file is downloaded$/m, name);
    assert.match(said, /^0 failed$/m, `${name}: ${said}`);
  }
});
