#!/usr/bin/env node
// The checks of scripts/verify, in order, and the runner that stops at the first failure.
// Usage: node tools/verify-checks.mjs [--list] [--checks <file.json>]
// Exit 0 = all passed, 1 = a check failed, 2 = could not run.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));

// The installed Blood is the one checked and used: it must not switch or download by itself.
const env = { ...process.env, BLOOD_TOOLCHAIN: 'local', BLOOD_TOOLCHAIN_AUTO: '0' };
env.BOARDY_FILE = join(root, 'bdownloader.board.md');
delete env.TYPESAFE_API_KEY; // no check needs it: conformance runs offline

class CheckFailed extends Error {}

function run(command, args, { capture = false } = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    env,
    stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  if (result.error) throw new CheckFailed(`cannot run ${command}: ${result.error.message}`);
  if (!capture && result.status !== 0) {
    throw new CheckFailed(`${command} ${result.signal ? `was stopped by ${result.signal}` : `exited ${result.status}`}`);
  }
  return result.stdout;
}

const command = (name, ...argv) => ({ name, run: () => void run(argv[0], argv.slice(1)) });

// Blood can give up because another `blood` took over the same source, which says nothing about the
// source. Only when that is all it says is it run again, a few times. Any other failure counts at once.
const SUPERSEDED = /^error: source was superseded by a newer owner( \(pid \d+[^)\n]*\))?$/;

const bloodCommand = (name, ...argv) => ({
  name,
  run: () => {
    for (let left = 4; ; left--) {
      const result = spawnSync(argv[0], argv.slice(1), {
        cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 1 << 28,
      });
      if (result.error) throw new CheckFailed(`cannot run ${argv[0]}: ${result.error.message}`);
      process.stdout.write(result.stdout);
      process.stderr.write(result.stderr);
      if (result.status === 0) return;
      if (!left || !SUPERSEDED.test((result.stdout + result.stderr).trim())) {
        throw new CheckFailed(`${argv[0]} ${result.signal ? `was stopped by ${result.signal}` : `exited ${result.status}`}`);
      }
      console.log('verify: another blood took over the source; again');
    }
  },
});

function toolchain() {
  const pinned = /\btoolchain:\s*"([^"]+)"/.exec(readFileSync(join(root, 'workspace.blood'), 'utf8'))?.[1];
  if (!pinned) throw new CheckFailed('workspace.blood pins no toolchain');
  const output = run('blood', ['--version'], { capture: true });
  const installed = /^blood (\S+)/m.exec(output)?.[1];
  if (installed !== pinned) {
    throw new CheckFailed(`installed Blood is ${installed ?? 'unknown'}, workspace.blood pins ${pinned}`);
  }
}

// Unit tests are the `test` blocks outside the acceptance suites, which `haemo test` runs.
function unitTests() {
  const output = run('blood', ['test', '--list', '--json'], { capture: true });
  let listing;
  try {
    listing = JSON.parse(output.trim().split('\n').at(-1));
  } catch {
    throw new CheckFailed(`cannot read the output of blood test --list:\n${output}`);
  }
  // With no test at all, Blood refuses with "no matching tests". Anything else is a real failure.
  const refusals = listing.refusals.filter((r) => r.why !== 'no matching tests');
  if (refusals.length || (!listing.ok && !listing.refusals.length)) {
    throw new CheckFailed(`blood test refused:\n${refusals.map((r) => r.why).join('\n') || output}`);
  }
  const names = listing.choices.filter((c) => !/^(haemo_gen|features|steps)\//.test(c.path)).map((c) => c.name);
  if (!names.length) return 'no unit tests yet';
  // Twice Blood's own limit, for a machine that runs several checks at once. A case that hangs still ends.
  run('blood', ['test', '--timeout=60', '--exact', ...names.flatMap((name) => ['-k', name])]);
}

function toolTests() {
  const dir = join('tools', 'tests');
  const files = readdirSync(join(root, dir)).filter((f) => f.endsWith('.test.mjs'));
  if (!files.length) throw new CheckFailed(`no tests in ${dir}`);
  run('node', ['--test', ...files.sort().map((f) => join(dir, f))]);
}

const hasFeature = (dir) =>
  existsSync(dir) &&
  readdirSync(dir, { withFileTypes: true }).some((e) =>
    e.isDirectory() ? hasFeature(join(dir, e.name)) : e.name.endsWith('.feature'),
  );

// `haemo test` exits 2 when there is no scenario at all. Only that case is left out.
function haemoTest() {
  if (!hasFeature(join(root, 'features'))) return 'no .feature files under features/ yet';
  run('haemo', ['test', '--locked']);
}

// The changes whose phase is closed: trace fails for any of their scenarios that has no test. The
// gate task of each phase adds its change here.
const STRICT = ['phase-1-foundation', 'phase-2-engine', 'phase-3-link-grabber', 'phase-4-accounts-plugins', 'phase-5-extraction-import'];

const CHECKS = [
  { name: 'toolchain', run: toolchain },
  // Keep this before every check that builds or runs Blood code (check, lint, tests, haemo).
  // A package can give itself file access through `test_caps` or a missing `caps` line, and
  // `blood test` then runs that code. The manifest check only protects if nothing has run yet.
  command('package access', 'node', 'tools/access.mjs'),
  command('plugin registry', 'node', 'tools/registry.mjs', '--check'),
  bloodCommand('blood check', 'blood', 'check'),
  bloodCommand('blood lint', 'sh', '.githooks/lint'),
  command('windows trial', 'node', 'tools/windows-trial.mjs'),
  command('plugin reference', 'node', 'tools/sdk-reference.mjs', '--check'),
  command('plugin template', 'node', 'tools/plugin-template.mjs', '--check'),
  command('plugin pages', 'node', 'tools/site-pages.mjs', '--check'),
  command('format', 'sh', '.githooks/format', '--all'),
  { name: 'unit tests', run: unitTests },
  { name: 'tool tests', run: toolTests },
  command('haemo check', 'haemo', 'check'),
  { name: 'haemo test', run: haemoTest },
  command('trace', 'node', 'tools/trace.mjs', ...STRICT.flatMap((change) => ['--strict', change])),
  command('conformance', 'scripts/conformance', '--offline'),
  command('workflows', 'node', 'tools/workflows.mjs'),
  command('image pins', 'node', 'tools/image.mjs'),
  command('secret scan', 'node', 'tools/secrets.mjs', '--all'),
  command('openspec', 'openspec', 'validate', '--all', '--strict'),
  command('boardy', 'boardy', 'validate'),
];

function main() {
  let options;
  try {
    ({ values: options } = parseArgs({
      options: { list: { type: 'boolean' }, checks: { type: 'string' } },
    }));
  } catch (error) {
    console.error(`verify: ${error.message}\nusage: scripts/verify [--docker] [--list] [--checks FILE]`);
    return 2;
  }
  let checks = CHECKS;
  if (options.checks) {
    checks = JSON.parse(readFileSync(options.checks, 'utf8')).map((c) => (c.command[0] === 'blood' ? bloodCommand : command)(c.name, ...c.command));
  }
  if (!checks.length) {
    console.error('verify: no checks');
    return 2;
  }
  if (options.list) {
    for (const check of checks) console.log(check.name);
    return 0;
  }

  const done = [];
  for (const check of checks) {
    console.log(`==> ${check.name}`);
    const start = performance.now();
    const time = () => `${((performance.now() - start) / 1000).toFixed(1)}s`;
    try {
      const skipped = check.run();
      done.push(`${skipped ? 'skip' : 'ok  '} ${check.name} (${time()})${skipped ? `: ${skipped}` : ''}`);
    } catch (error) {
      if (!(error instanceof CheckFailed)) console.error(error);
      else console.error(`${check.name}: ${error.message}`);
      console.error(`verify: FAILED at ${check.name} (${time()})`);
      return 1;
    }
  }
  console.log(`\n${done.join('\n')}\nverify: all ${done.length} checks passed`);
  return 0;
}

process.exitCode = main();
