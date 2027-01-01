import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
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

// The plugin manifest rules. The broken ones are cases of docs/findings/plugins/run.sh: each one builds
// a workspace whose only fault is that one, so each rule fails by itself.
const pluginConfig = {
  packages: {
    'pkg/plugin': { name: 'bd.plugin', caps: [], ffi: false },
    'pkg/store': { name: 'bd.store', caps: ['.Fs'], ffi: false },
    'apps/bdownloader': { name: 'bd.app', caps: ['.Fs'], ffi: false },
  },
  plugins: { caps: [], ffi: false, deps: ['bd.plugin'] },
};
const PLUGIN = 'plugins/plug/package.blood';
const SOURCE = 'plugins/plug/lib.blood';
const pluginManifest = (extra = '', dep = 'Dep { name: "bd.plugin", caps: [] }') =>
  manifest('bd.plugins.plug', `    caps: []\n    deps: [\n        ${dep}\n    ]\n${extra}`);
const appManifest = (dep) => manifest('bd.app', `    caps: []\n    deps: [${dep}]\n`);
const source = (body = 'pub fn step() -> u64 { 1 }') => `// A plugin.\nnamespace bd.plugins.plug\n\n${body}\n`;

function pluginFailures(changes = {}) {
  const root = workspace({
    'tools/access.json': JSON.stringify(pluginConfig),
    'pkg/plugin/package.blood': manifest('bd.plugin', '    caps: []\n'),
    'apps/bdownloader/package.blood': appManifest('Dep { name: "bd.plugins.plug", caps: [] }'),
    [PLUGIN]: pluginManifest(),
    [SOURCE]: source(),
    ...changes,
  });
  try {
    return checkWorkspace(root).failures;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// The app may use FFI itself here, so that only the rules for plugins can refuse it.
const appMayUseFfi = {
  'tools/access.json': JSON.stringify({
    ...pluginConfig,
    packages: { ...pluginConfig.packages, 'apps/bdownloader': { name: 'bd.app', caps: [], ffi: true } },
  }),
};

const broken = [
  ['test_caps', { [PLUGIN]: pluginManifest('    test_caps: [.Fs]\n') }, /test_caps/],
  ['an empty test_caps', { [PLUGIN]: pluginManifest('    test_caps: []\n') }, /test_caps/],
  ['no caps line', { [PLUGIN]: manifest('bd.plugins.plug') }, /missing caps/],
  ['widened caps', { [PLUGIN]: manifest('bd.plugins.plug', '    caps: [.Fs]\n') }, /declares \.Fs in caps/],
  ['ffi', { [PLUGIN]: pluginManifest('    ffi: Ffi { symbols: ["getpid"] }\n') }, /has ffi|uses FFI/],
  ['an ffi of .None', { [PLUGIN]: pluginManifest('    ffi: .None\n') }, /has ffi/],
  ['src', { [PLUGIN]: pluginManifest('    src: "../helper"\n') }, /has src/],
  ['another field', { [PLUGIN]: pluginManifest('    entry: "bd.plugins.plug.main"\n') }, /only name, caps, deps/],
  ['a dependency off the list', { [PLUGIN]: pluginManifest('', 'Dep { name: "helper", caps: [] }') }, /depends on helper/],
  ['a test dependency off the list', { [PLUGIN]: pluginManifest('    test_deps: [Dep { name: "helper", caps: [] }]\n') }, /depends on helper/],
  ['a dependency from somewhere else', { [PLUGIN]: pluginManifest('', 'Dep { name: "bd.plugin", source: .Git { url: "x" }, caps: [] }') }, /only name, caps, deps/],
  ['a dependency of the list that goes further', { 'pkg/plugin/package.blood': manifest('bd.plugin', '    caps: []\n    deps: [Dep { name: "helper", caps: [] }]\n') }, /bd\.plugin.*helper/],
  ['allow_ffi on the plugin', { ...appMayUseFfi, 'apps/bdownloader/package.blood': appManifest('Dep { name: "bd.plugins.plug", caps: [], allow_ffi: true }') }, /allow_ffi/],
  ['allow_callbacks on the plugin', { ...appMayUseFfi, 'apps/bdownloader/package.blood': appManifest('Dep { name: "bd.plugins.plug", caps: [], allow_callbacks: true }') }, /allow_callbacks/],
  ['allow_ffi on the way to a plugin', {
    'package.blood': manifest('acceptance', '    caps: []\n    deps: [Dep { name: "bd.app", caps: [], allow_ffi: true }]\n'),
    'tools/access.json': JSON.stringify({ ...pluginConfig, packages: { ...pluginConfig.packages, '.': { name: 'acceptance', caps: [], ffi: true } } }),
  }, /allow_ffi.*bd\.app/],
  ['a Grant to a plugin', { ...appMayUseFfi, 'workspace.blood': 'Workspace {\n    grants: [Grant { via: ["bd.app", "bd.plugins.plug"], source: .Blood, caps: [], allow_ffi: true }]\n}\n' }, /Grant.*allow_ffi/],
  ['a plugin Dep without caps', { 'apps/bdownloader/package.blood': appManifest('Dep { name: "bd.plugins.plug" }') }, /caps: \[\]/],
  ['a namespace of the host', { [SOURCE]: source('namespace host\n\npub fn planted() -> u64 { 1 }') }, /namespace host/],
  ['a namespace of std', { 'plugins/plug/extra.blood': 'namespace std.sys\npub fn planted() -> u64 { 1 }\n' }, /namespace std\.sys/],
  ['no namespace', { [SOURCE]: 'pub fn step() -> u64 { 1 }\n' }, /no namespace/],
  ['a plugin that takes another name', { [PLUGIN]: manifest('host', '    caps: []\n'), 'apps/bdownloader/package.blood': appManifest('') }, /must be named bd\.plugins\.plug/],
  ['dbg', { [SOURCE]: source('pub fn step(s: str) -> str { let _ = dbg(s.clone()); s.clone() }') }, /dbg/],
  ['dbg inside a string', { [SOURCE]: source('pub fn step(s: str) -> str { "${dbg(s.clone())}" }') }, /dbg/],
  ['perf.now_ns', { [SOURCE]: source('pub fn step() -> u64 { std.perf.now_ns() }') }, /now_ns/],
  ['a file that belongs to no plugin', { 'plugins/loose.blood': 'namespace acceptance\n' }, /plugins\/loose\.blood/],
  ['a package inside a plugin', { 'plugins/plug/build/package.blood': manifest('bd.plugins.plug', '    caps: []\n') }, /plugins\/plug\/build/],
];

test('a plugin within every rule passes', () => {
  assert.deepEqual(pluginFailures(), []);
});

for (const [rule, changes, message] of broken) {
  test(`plugin rule: ${rule}`, () => {
    const failures = pluginFailures(changes);
    assert.ok(failures.length > 0, 'nothing failed');
    for (const failure of failures) assert.match(failure, message);
  });
}

test('[site-plugins] Plugin that widens its own access', () => {
  // The manifest from the scenario. Its test would read a file if anything ran it.
  const failures = pluginFailures({
    [PLUGIN]: pluginManifest('    test_caps: [.Fs]\n'),
    'plugins/plug/lib_tests.blood':
      'namespace bd.plugins.plug\ntest "reads" { provide { std.sys.SystemFs } { let _ = std.sys.Fs.read_text("/etc/hostname")? } }\n',
  });
  assert.ok(failures.some((failure) => /bd\.plugins\.plug.*test_caps/.test(failure)), failures.join('\n'));
  // "Before any of the plugin's code runs": verify stops at the first check that fails, and the
  // access check comes before every check that builds or runs Blood code.
  const listed = execFileSync(process.execPath, [join(repo, 'tools', 'verify-checks.mjs'), '--list'], { encoding: 'utf8' })
    .trim()
    .split('\n');
  const access = listed.indexOf('package access');
  assert.ok(access >= 0, listed.join('\n'));
  for (const runsCode of ['blood check', 'blood lint', 'unit tests', 'haemo test']) {
    assert.ok(listed.indexOf(runsCode) > access, `${runsCode} comes before package access`);
  }
});
