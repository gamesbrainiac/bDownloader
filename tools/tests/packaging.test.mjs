// Tests for packaging/ that need no Docker and no macOS or Windows: the gate of installers.yml and
// dry runs of the macOS and Windows scripts. packaging/test-linux.sh tests the Linux packages.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { withConsole } from '../../packaging/windows/console.mjs';

const packaging = fileURLToPath(new URL('../../packaging', import.meta.url));

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'bd-packaging-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'program'), 'stand-in, never released');
  return dir;
}

function sh(script, args, env = {}) {
  // Only these variables, so that signing credentials of this machine never reach a test.
  return spawnSync('bash', [join(packaging, script), ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, ...env },
  });
}

test('packaging: installers.yml packages the app, or a stand-in only when a person asks', (t) => {
  const dir = scratch(t);
  const plan = (event, ref, standin) => {
    const output = join(dir, 'output');
    writeFileSync(output, '');
    const result = sh('plan.sh', [], {
      BD_ROOT: dir, GITHUB_EVENT_NAME: event, GITHUB_REF_NAME: ref, STANDIN: standin, GITHUB_OUTPUT: output,
    });
    return { ...result, output: readFileSync(output, 'utf8') };
  };
  const refused = (why, ...args) => {
    const result = plan(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, why);
    assert.equal(result.output, '');
  };
  assert.equal(plan('workflow_dispatch', 'main', 'true').output, 'version=0.0.0\ntest=1\n');
  refused(/apps\/bdownloader does not exist/, 'push', 'v1.0.0', '');
  mkdirSync(join(dir, 'apps', 'bdownloader'), { recursive: true });
  refused(/no APP_VERSION/, 'workflow_dispatch', 'main', 'false');
  mkdirSync(join(dir, 'pkg', 'store'), { recursive: true });
  writeFileSync(join(dir, 'pkg', 'store', 'lib.blood'), 'pub const APP_VERSION: str = "1.0.0"\n');
  assert.equal(plan('workflow_dispatch', 'main', 'false').output, 'version=1.0.0\ntest=\n');
  assert.equal(plan('push', 'v1.0.0', '').output, 'version=1.0.0\ntest=\n');
  assert.equal(plan('push', 'v1.0.0-rc.1', 'true').output, 'version=1.0.0-rc.1\ntest=\n');
  refused(/the app says 1\.0\.0/, 'push', 'v1.0.1', '');
  refused(/not a version/, 'push', 'v1;rm', '');
});

const macCredentials = Object.fromEntries(
  ['CERTIFICATE_P12', 'CERTIFICATE_PASSWORD', 'SIGN_IDENTITY', 'NOTARY_APPLE_ID', 'NOTARY_TEAM_ID', 'NOTARY_PASSWORD']
    .map((name) => [`MACOS_${name}`, name === 'CERTIFICATE_P12' ? 'aGVsbG8=' : `value-of-${name}`]),
);

test('packaging: macOS without every credential is unsigned and says so', (t) => {
  const dir = scratch(t);
  const { MACOS_NOTARY_PASSWORD: _, ...some } = macCredentials;
  const result = sh('macos.sh', [join(dir, 'program'), '1.2.3-rc.1', join(dir, 'out')], {
    ...some, BD_DRY_RUN: '1', BD_TEST: '1',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /bdownloader-1\.2\.3-rc\.1-macos-arm64-unsigned-TEST-NOT-A-RELEASE\.dmg/);
  assert.match(result.stdout, /codesign --force --sign - /);
  assert.doesNotMatch(result.stdout, /notarytool|stapler/);
  const app = join(dir, 'out', 'bDownloader.app', 'Contents');
  assert.match(readFileSync(join(app, 'Info.plist'), 'utf8'), /<string>1\.2\.3<\/string>/);
  assert.equal(readFileSync(join(app, 'Resources', 'bdownloader.icns')).toString('latin1', 0, 4), 'icns');
  const licences = ['bdownloader.txt', 'public-suffix-list.txt', 'wamr.txt'];
  assert.deepEqual(readdirSync(join(app, 'Resources', 'licenses')).sort(), licences);
});

test('packaging: the notices of WAMR and the suffix list say where the source of what we ship is', () => {
  const read = (...path) => readFileSync(join(packaging, '..', ...path), 'utf8');
  const wamr = read('packaging', 'licences', 'wamr.txt');
  assert.match(wamr, /Apache License\s+Version 2\.0/);
  assert.match(wamr, /LLVM Exceptions to the Apache 2\.0 License/);
  const list = read('packaging', 'licences', 'public-suffix-list.txt');
  assert.match(list, /Mozilla Public License Version 2\.0/);
  const commit = (text, line) => line.exec(text)?.[1];
  for (const [notice, source, name] of [
    [wamr, read('packaging', 'wamr', 'add'), 'WAMR'],
    [list, read('pkg', 'pluginstore', 'suffixes.sh'), 'the suffix list'],
  ]) {
    const pinned = commit(source, /^commit=([0-9a-f]{40}) /m);
    assert.ok(pinned, name);
    assert.equal(commit(notice, /^Commit: ([0-9a-f]{40})$/m), pinned, name);
  }
  assert.ok(read('pkg', 'pluginstore', 'suffixes.blood').includes(commit(list, /^Commit: ([0-9a-f]{40})$/m)));
});

test('packaging: macOS with credentials signs and notarises, and prints no secret', (t) => {
  const dir = scratch(t);
  const result = sh('macos.sh', [join(dir, 'program'), '1.2.3', join(dir, 'out')], {
    ...macCredentials, BD_DRY_RUN: '1', BD_TEST: '1',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /notarytool submit/);
  assert.match(result.stdout, /stapler staple/);
  assert.doesNotMatch(result.stdout, /unsigned|value-of-(CERTIFICATE|NOTARY)/);
});

test('packaging: the Windows installer is named experimental', (t) => {
  const dir = scratch(t);
  const result = sh('windows.sh', [join(dir, 'program'), '1.2.3', join(dir, 'out')], { BD_DRY_RUN: '1', BD_TEST: '1' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /bdownloader-1\.2\.3-windows-x86_64-experimental-TEST-NOT-A-RELEASE\.msi/);
  assert.deepEqual(readdirSync(join(dir, 'out', 'stage')).sort(), ['bdownloader.com', 'bdownloader.exe', 'bdownloader.ico', 'licenses']);
  // Not without the licences, but that is not what stops it here.
  const real = sh('windows.sh', [join(dir, 'program'), '1.2.3', join(dir, 'real')], { BD_DRY_RUN: '1', BD_LICENSES: dir });
  assert.equal(real.status, 1);
  assert.match(real.stderr, /the program must have a window/);
  writeFileSync(join(dir, 'needy'), 'MZ ... VCRUNTIME140_1.dll ...');
  const needy = sh('windows.sh', [join(dir, 'needy'), '1.2.3', join(dir, 'needy-out')], { BD_DRY_RUN: '1', BD_TEST: '1' });
  assert.equal(needy.status, 1);
  assert.match(needy.stderr, /needs a DLL of Visual C\+\+/);
});

test('packaging: the program for terminals is the app, marked as one with a console', () => {
  // The head of a 64-bit program, by Microsoft's "PE Format".
  const program = (subsystem, { magic = 0x20b, signed = 0 } = {}) => {
    const file = Buffer.alloc(600, 0x55);
    file.write('MZ', 0, 'latin1');
    file.writeUInt32LE(128, 0x3c);
    file.write('PE\0\0', 128, 'latin1');
    file.writeUInt16LE(magic, 152);
    file.writeUInt32LE(0, 152 + 64);
    file.writeUInt16LE(subsystem, 152 + 68);
    file.writeUInt32LE(signed, 152 + 144);
    return file;
  };
  assert.deepEqual(withConsole(program(2)), program(3));
  assert.throws(() => withConsole(program(3)), /with a window/);
  assert.throws(() => withConsole(program(2, { magic: 0x10b })), /64 bits/);
  assert.throws(() => withConsole(program(2, { signed: 900 })), /signed/);
  for (const other of [Buffer.alloc(0), Buffer.from('MZ'), Buffer.alloc(600)]) assert.throws(() => withConsole(other), /not a program for Windows/);
});

test('packaging: a release without the bundled licences is refused', (t) => {
  const dir = scratch(t);
  for (const script of ['macos.sh', 'windows.sh']) {
    const result = sh(script, [join(dir, 'program'), '1.2.3', join(dir, 'out')], { BD_DRY_RUN: '1' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /BD_LICENSES/);
  }
});

// The check of the processor that a released program asks for, on two tiny programs of our own.
test('packaging: a release whose own code needs AVX is refused', { skip: process.arch !== 'x64' }, (t) => {
  const dir = scratch(t);
  const source = join(dir, 'a.c');
  writeFileSync(source, 'float bd_sum[64];\n__attribute__((noinline)) void bd_add(const float *x) { for (int i = 0; i < 64; i++) bd_sum[i] += x[i]; }\n'
    + 'int main(void) { bd_add(bd_sum); return 0; }\n');
  const check = (march) => {
    const named = join(dir, `${march}.symbols`);
    const folder = join(dir, march);
    mkdirSync(folder);
    const built = spawnSync('clang', ['-O2', `-march=${march}`, '-o', named, source], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr);
    assert.equal(spawnSync('strip', ['-o', join(folder, 'bdownloader'), named]).status, 0);
    return sh('check.sh', [folder], { BD_SYMBOLS: named });
  };
  const old = check('x86-64-v2');
  assert.equal(old.status, 0, old.stderr);
  const newer = check('x86-64-v3');
  assert.equal(newer.status, 1, newer.stdout);
  assert.match(newer.stderr, /needs a newer processor than x86-64-v2: .*bd_add/);
});

// What the arm64 build needs: Ubuntu's sysroot has absolute links, which lead a linker out of it.
test('packaging: the links of a sysroot lead into it', { skip: process.platform !== 'linux' }, (t) => {
  const root = join(scratch(t), 'sysroot');
  mkdirSync(join(root, 'usr', 'lib', 'arch'), { recursive: true });
  symlinkSync('usr/lib', join(root, 'lib'));
  writeFileSync(join(root, 'usr', 'lib', 'arch', 'libm.so.6'), 'the old one');
  symlinkSync('/lib/arch/libm.so.6', join(root, 'usr', 'lib', 'arch', 'libm.so'));
  const result = sh('app/sysroot-links', [root]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(root, 'usr', 'lib', 'arch', 'libm.so'), 'utf8'), 'the old one');
  assert.doesNotMatch(readlinkSync(join(root, 'usr', 'lib', 'arch', 'libm.so')), /^\//);
});

test('packaging: a build that needs a newer glibc names the symbols and who uses them', { skip: process.platform !== 'linux' }, (t) => {
  const dir = scratch(t);
  writeFileSync(join(dir, 'user.c'), '#include <stdio.h>\nint main(void) { puts("x"); return 0; }\n');
  const clang = (...args) => assert.equal(spawnSync('clang', args, { cwd: dir, encoding: 'utf8' }).status, 0);
  clang('-c', 'user.c', '-o', 'user.o');
  clang('user.o', '-o', 'program', '-Wl,-Map=link.map', '-Wl,--cref');
  const check = (limit) => sh('app/glibc-check', [join(dir, 'program'), join(dir, 'link.map'), limit]);
  const fine = check('99');
  assert.equal(fine.status, 0, fine.stderr);
  assert.match(fine.stdout, /^2\.\d+\n$/);
  const refused = check('2.0');
  assert.equal(refused.status, 1, refused.stdout);
  assert.match(refused.stderr, /puts \(GLIBC_[\d.]+\)\n(.*\n)*? +used by .*user\.o/);
});

test('packaging: the check for AVX leaves an arm64 program alone', (t) => {
  const dir = scratch(t);
  const folder = join(dir, 'tree');
  mkdirSync(folder);
  // The start of an ELF file for arm64: its machine, 183, is at byte 18.
  const header = Buffer.alloc(64);
  header.write('\x7fELF', 'latin1');
  header.writeUInt16LE(183, 18);
  writeFileSync(join(folder, 'bdownloader'), header);
  writeFileSync(join(dir, 'symbols'), header);
  const result = sh('check.sh', [folder], { BD_SYMBOLS: join(dir, 'symbols') });
  assert.equal(result.status, 0, result.stderr);
});
