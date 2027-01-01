// The reference of the plugin SDK, made by tools/sdk-reference.mjs. Needs Blood.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const tool = join(root, 'tools', 'sdk-reference.mjs');
const env = { ...process.env, BLOOD_TOOLCHAIN: 'local', BLOOD_TOOLCHAIN_AUTO: '0' };
const node = (...args) => spawnSync(process.execPath, args, { cwd: root, env, encoding: 'utf8' });
const verify = (...args) => spawnSync(join(root, 'scripts', 'verify'), args, { cwd: root, env, encoding: 'utf8' });

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'sdk-reference-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A package of one public function, with the list that names it as the whole SDK.
function fixture(dir, source) {
  writeFileSync(join(dir, 'package.blood'), 'Package {\n    name: "demo"\n    caps: []\n}\n');
  writeFileSync(join(dir, 'lib.blood'), `namespace demo\n\n${source}`);
  const groups = [{ title: 'All', intro: 'Everything.', items: ['lonely'] }];
  writeFileSync(join(dir, 'sdk.json'), JSON.stringify({ package: '.', namespace: 'demo', groups, internal: [] }));
}

test('[plugin-sdk] Every public item is described', (t) => {
  const out = join(scratch(t), 'reference.md');
  const made = node(tool, '--out', out);
  assert.equal(made.status, 0, made.stderr);

  const reference = readFileSync(out, 'utf8');
  const sections = new Map(reference.split(/^### /m).slice(1).map((s) => [s.split('\n', 1)[0], s.split(/^## /m)[0]]));
  const list = JSON.parse(readFileSync(join(root, 'tools', 'sdk.json'), 'utf8'));
  const names = list.groups.flatMap((group) => group.items);
  const shown = JSON.parse(
    execFileSync('blood', ['--json', 'show', '--docs', ...names.map((n) => `bd.plugin.${n}`)], {
      cwd: root, env, encoding: 'utf8', maxBuffer: 1 << 26,
    }),
  );
  assert.equal(shown.items.length, names.length);

  let fields = 0;
  for (const item of shown.items) {
    const name = item.name.slice('bd.plugin.'.length);
    const section = sections.get(name);
    assert.ok(section, `no section for ${name}`);
    // The description is the text after the signature.
    assert.match(section, /```\n\n[^\n-]/, `no description of ${name}`);
    for (const member of item.member_docs) {
      // A private field is not part of the SDK. Blood shows a name that is also a keyword as `r#name`.
      if (new RegExp(`\\n  priv (r#)?${member.name}:`).test(item.text)) continue;
      const line = new RegExp(`^- \\*\\*\`${member.name}\`\\*\\*.* — \\S`, 'm');
      assert.match(section, line, `no description of ${name}.${member.name}`);
      fields++;
    }
  }
  assert.ok(fields > 100, `only ${fields} fields and variants`);
});

test('[plugin-sdk] Undescribed item', (t) => {
  const dir = scratch(t);
  fixture(dir, 'pub fn lonely() -> u64 { 1 }\n');
  const checks = join(dir, 'checks.json');
  const command = ['node', tool, '--check', '--root', dir, '--list', 'sdk.json', '--out', 'reference.md'];
  writeFileSync(checks, JSON.stringify([{ name: 'plugin reference', command }]));

  const run = verify('--checks', checks);

  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stderr, /demo\.lonely has no description/);
  assert.match(run.stderr, /FAILED at plugin reference/);
  // The real checks have this one.
  assert.match(verify('--list').stdout, /^plugin reference$/m);
});

test('the reference check fails on an old page and on an item in no list', (t) => {
  const dir = scratch(t);
  fixture(dir, '/// One.\npub fn lonely() -> u64 { 1 }\n');
  const run = (...more) => node(tool, '--root', dir, '--list', 'sdk.json', '--out', 'reference.md', ...more);
  assert.equal(run().status, 0);
  assert.equal(run('--check').status, 0);

  writeFileSync(join(dir, 'lib.blood'), 'namespace demo\n\n/// Two.\npub fn lonely() -> u64 { 1 }\n');
  const old = run('--check');
  assert.equal(old.status, 1);
  assert.match(old.stderr, /reference\.md is out of date/);

  writeFileSync(join(dir, 'more.blood'), 'namespace demo\n\n/// New.\npub fn stray() -> u64 { 2 }\n');
  const stray = run('--check');
  assert.equal(stray.status, 1);
  assert.match(stray.stderr, /demo\.stray is public but is neither in the SDK list nor internal/);
});

test('another blood on the same source is waited out, and not for ever', (t) => {
  const dir = scratch(t);
  fixture(dir, '/// One.\npub fn lonely() -> u64 { 1 }\n');
  // A `blood` that gives up so often first, and then is the real one.
  const real = execFileSync('sh', ['-c', 'command -v blood'], { env, encoding: 'utf8' }).trim();
  const fake = join(dir, 'blood');
  writeFileSync(
    fake,
    `#!/bin/sh\nn=$(cat "${dir}/left")\nif [ "$n" -gt 0 ]; then echo $((n - 1)) > "${dir}/left"; echo '{"message":"source was superseded by a newer owner"}'; exit 1; fi\nexec "${real}" "$@"\n`,
  );
  chmodSync(fake, 0o755);
  const run = (times) => {
    writeFileSync(join(dir, 'left'), `${times}`);
    const args = [tool, '--root', dir, '--list', 'sdk.json', '--out', 'reference.md'];
    return spawnSync(process.execPath, args, { env: { ...env, PATH: `${dir}:${env.PATH}` }, encoding: 'utf8' });
  };
  assert.equal(run(2).status, 0);
  const never = run(1000);
  assert.equal(never.status, 2);
  assert.match(never.stderr, /superseded/);
});
