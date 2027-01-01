#!/usr/bin/env node
// The real container run behind scripts/privacy-test. See scripts/privacy-test for the usage.
// With no program it uses the stand-ins, and with --app the real app, which docker/app/build makes.
import { execFile, execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { IMAGE, runProgram } from './harness.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');
const exec = promisify(execFile);
const docker = async (args) => {
  try {
    const { stdout, stderr } = await exec('docker', args, { maxBuffer: 1 << 26, timeout: 60_000 });
    return { status: 0, stdout, stderr };
  } catch (error) {
    return { status: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr || error.message };
  }
};

function build() {
  const run = (command, args) => execFileSync(command, args, { cwd: root, stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    run('docker', ['image', 'inspect', 'bdownloader-dev']);
  } catch {
    run(`${root}/scripts/docker-build`, []);
  }
  run('docker', ['build', '--network', 'none', '-t', IMAGE, `${root}/docker/privacy`]);
}

const APP_IMAGE = 'bd-window-desktop';
const standin = (mode) => ['node', 'tools/privacy/standin.mjs', mode];
const crashed = { crash: true, crashFile: '/tmp/crash.log' };
// name, stand-in, what the harness must report (nothing = must pass)
const SUITE = [
  ['First start', 'idle'],
  ['No silent update check', 'idle'],
  ['Crash', 'crash', [], crashed],
  ['proof: request by name', 'http', ['DNS query probe-http.test', 'port 80']],
  ['proof: literal IP', 'ip', ['TCP to 1.1.1.1 port 443']],
  ['proof: UDP packet', 'udp', ['UDP to 198.51.100.7 port 9999']],
  ['proof: DNS lookup', 'dns', ['DNS query probe-dns.test']],
  ['proof: request during shutdown', 'shutdown', ['DNS query probe-shutdown.test']],
  ['proof: crash report sent', 'crash-send', ['DNS query probe-crash-report.test'], crashed],
];

// Where the app keeps what it knows of a crash, until its next start has told the user.
const APP_CRASH = { crash: true, crashFile: '/tmp/home/.local/share/bdownloader/crash-new.txt' };
// name, session of docker/app/session, the links that it adds, other options of runProgram
const APP_SUITE = [
  ['First start', 'first-start', []],
  ['No silent update check', 'old-check', []],
  ['Crash', 'crash', [], APP_CRASH],
  ['A whole session without consent, only to the host of the added link', 'whole', [{ name: 'added.test', port: 8080 }]],
];

// The app as it ships, without the test plugins. APP_WS is a folder that docker/app/build has made.
async function appSuite() {
  const work = mkdtempSync(join(tmpdir(), 'bd-privacy-app-'));
  const run = (command, args) =>
    execFileSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const app = join(work, 'app');
    run('docker/app/fixtures', [app]);
    if (!process.env.APP_WS) run('docker/app/build', [work]);
    cpSync(join(process.env.APP_WS ?? join(work, 'ws'), 'bdownloader'), join(app, 'bdownloader'));
    for (const file of ['hands.sh', 'session']) cpSync(join(root, 'docker/app', file), join(app, file));
    writeFileSync(join(app, 'ca.crt'), run('docker', ['run', '--rm', 'bdownloader-dev', 'cat', '/etc/ssl/certs/ca-certificates.crt']));
    run('docker', ['build', '-q', '--target', 'desktop', '-t', APP_IMAGE, 'docker/window']);
    run('chmod', ['-R', 'a+rX', work]);
    return await report(
      APP_SUITE.map(([name, session, links, options = {}]) => [
        name, [], {
          program: ['bash', '/app/session', session],
          image: APP_IMAGE,
          mounts: [`${app}:/app:ro`, `${app}/ca.crt:/etc/ssl/certs/ca-certificates.crt:ro`],
          links, done: 'session: done', seconds: 180, ...options,
        },
      ]),
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const suite = (seconds) =>
  report(SUITE.map(([name, mode, expected = [], options = {}]) => [name, expected, { program: standin(mode), seconds, ...options }]));

// Runs each [name, what must be reported, options of runProgram] and prints a line for it.
async function report(runs) {
  const results = await Promise.all(
    runs.map(async ([name, expected, options]) => {
      try {
        const attempts = await runProgram({ docker, root, ...options });
        const ok = expected.length
          ? expected.every((text) => attempts.some((a) => a.includes(text)))
          : attempts.length === 0;
        const nothing = options.links?.length ? 'nothing else recorded' : 'nothing recorded';
        const said = attempts.length ? `recorded ${attempts.join(', ')}` : nothing;
        return { ok, line: `${ok ? 'ok  ' : 'FAIL'} ${name}: ${expected.length ? 'harness failed it, ' : ''}${said}` };
      } catch (error) {
        return { ok: false, line: `FAIL ${name}: could not check: ${error.message}` };
      }
    }),
  );
  for (const r of results) console.log(r.line);
  return results.every((r) => r.ok) ? 0 : 1;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      seconds: { type: 'string', default: '5' },
      crash: { type: 'boolean', default: false },
      'crash-file': { type: 'string' },
      app: { type: 'boolean', default: false },
    },
  });
  const seconds = Number(values.seconds);
  if (!(seconds > 0)) throw new Error('--seconds must be a positive number');
  build();
  if (values.app) return appSuite();
  if (!positionals.length) return suite(seconds);
  const attempts = await runProgram({
    docker, root, program: positionals, seconds, crash: values.crash, crashFile: values['crash-file'],
  });
  if (!attempts.length) {
    console.log('privacy-test: nothing recorded');
    return 0;
  }
  console.error(`privacy-test: the program tried to send:\n${attempts.map((a) => `  ${a}`).join('\n')}`);
  return 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`privacy-test: could not check: ${error.stderr || error.message}`);
  process.exitCode = 2;
}
