#!/usr/bin/env node
// The real container run behind scripts/privacy-test. See scripts/privacy-test for the usage.
// With no program it uses the stand-ins. "First start", "No silent update check" and "Crash" are
// only proven for a stand-in here: they become real for the app in phase 6, which passes its own
// command.
import { execFile, execFileSync } from 'node:child_process';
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

async function suite(seconds) {
  const results = await Promise.all(
    SUITE.map(async ([name, mode, expected = [], options = {}]) => {
      try {
        const attempts = await runProgram({ docker, root, program: standin(mode), seconds, ...options });
        const ok = expected.length
          ? expected.every((text) => attempts.some((a) => a.includes(text)))
          : attempts.length === 0;
        const said = attempts.length ? `recorded ${attempts.join(', ')}` : 'nothing recorded';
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
    },
  });
  const seconds = Number(values.seconds);
  if (!(seconds > 0)) throw new Error('--seconds must be a positive number');
  build();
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
