import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPackage, checkWorkspace, parseManifest, loadConfig } from '../access.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');

const config = {
  packages: {
    'pkg/model': { name: 'bd.model', caps: [], ffi: false },
    'pkg/store': { name: 'bd.store', caps: ['.Fs'], ffi: false },
    'pkg/curl': { name: 'bd.curl', caps: [], ffi: true },
  },
  plugins: { caps: [], ffi: false },
};

const manifest = (name, extra = '') => `Package {\n    name: "${name}"\n${extra}}\n`;

function workspace(files) {
  const root = mkdtempSync(join(tmpdir(), 'access-'));
  for (const [path, text] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  return root;
}

test('[dev-workflow] Package without declared access', () => {
  const root = workspace({
    'tools/access.json': JSON.stringify(config),
    'pkg/model/package.blood': manifest('bd.model'),
  });
  try {
    const result = checkWorkspace(root);
    assert.equal(result.failures.length, 1);
    assert.match(result.failures[0], /bd\.model/);
    assert.match(result.failures[0], /missing caps/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('[dev-workflow] Package with extra access', () => {
  const failures = checkPackage(
    'plugins/example',
    manifest('example.plugin', '    caps: [.Net]\n'),
    config,
  );
  assert.equal(failures.length, 1);
  assert.match(failures[0], /example\.plugin/);
  assert.match(failures[0], /\.Net/);
});

test('package missing from access.json fails', () => {
  const failures = checkPackage('pkg/unknown', manifest('bd.unknown', '    caps: []\n'), config);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /not listed in tools\/access\.json/);
});

test('declared caps within the allowed maximum pass', () => {
  assert.deepEqual(checkPackage('pkg/store', manifest('bd.store', '    caps: [.Fs]\n'), config), []);
});

test('caps and test_caps are both checked', () => {
  const failures = checkPackage(
    'pkg/store',
    manifest('bd.store', '    caps: [.Fs]\n    test_caps: [.Process]\n'),
    config,
  );
  assert.equal(failures.length, 1);
  assert.match(failures[0], /\.Process in test_caps/);
});

test('undeclared FFI fails and declared FFI passes', () => {
  const failures = checkPackage(
    'pkg/model',
    manifest('bd.model', '    caps: []\n    ffi: Ffi {\n        symbols: ["x"]\n    }\n'),
    config,
  );
  assert.equal(failures.length, 1);
  assert.match(failures[0], /uses FFI/);
  assert.deepEqual(
    checkPackage('pkg/curl', manifest('bd.curl', '    caps: []\n    ffi: .Some { value: Ffi {} }\n'), config),
    [],
  );
});

test('an ffi of .None is not FFI use', () => {
  assert.deepEqual(
    checkPackage('pkg/model', manifest('bd.model', '    caps: []\n    ffi: .None\n'), config),
    [],
  );
});

test('comments and strings do not confuse the parser', () => {
  const source = [
    '/// caps: [.Net] in a doc comment',
    'Package {',
    '    name: "bd.store"  // caps: [.Process]',
    '    /* caps: [.Random] */',
    '    note: "caps: [.Clock] and { braces"',
    '    caps: [.Fs]',
    '    deps: [',
    '        Dep { name: "x", caps: [.Net, .Process] }',
    '    ]',
    '}',
  ].join('\n');
  const parsed = parseManifest(source);
  assert.equal(parsed.name, 'bd.store');
  assert.deepEqual(parsed.caps, ['.Fs']);
  assert.equal(parsed.usesFfi, false);
  assert.deepEqual(checkPackage('pkg/store', source, config), []);
});

test('allow_ffi inside a dependency counts as FFI use', () => {
  const source = manifest(
    'bd.app',
    '    caps: []\n    deps: [Dep { name: "watch", caps: [], allow_ffi: true }]\n',
  );
  assert.equal(parseManifest(source).usesFfi, true);
});

test('a manifest without a Package block is reported', () => {
  const failures = checkPackage('pkg/model', 'let x = 1\n', config);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /no Package block/);
});

test('the real repository passes', () => {
  const result = checkWorkspace(repo);
  assert.deepEqual(result.failures, []);
  assert.ok(loadConfig(repo).packages['pkg/model']);
});
