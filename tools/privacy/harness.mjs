// Runs a program in a network where a recorder answers every name, and says what it tried to send.
// `docker` is passed in, so that the tests can check the commands and the verdict without Docker.
//
// Three containers on an internal network (no route out):
//   recorder  docker/privacy/dns.mjs, logs every DNS query and answers with its own address
//   watch     docker/privacy/watch.c, routes all traffic to the recorder and logs every attempt
//   program   the tested command, with no extra rights, in the network namespace of `watch`
// A canary sent before and after the program proves that both logs were recording. Without it,
// a broken recorder would look exactly like a program that sends nothing.
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export const IMAGE = 'bdownloader-privacy';
const CANARY_IP = '192.0.2.1';

/** The harness could not check. Never a pass. */
export class HarnessError extends Error {}

export function parseLog(text) {
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        throw new HarnessError(`unreadable log line: ${line}`);
      }
    });
}

/**
 * What the program tried to send: the two logs without the canaries and the repeats. `links` are the { name, port } that
 * the user asked for: looking up such a name and connecting to its port is what the program is for. It must have
 * done both for each, or the run proves nothing.
 */
export function evaluate({ dns, wire, recorderIp, canary, links = [] }) {
  const isLink = (e) => e.proto === 'tcp' && e.dst === recorderIp && links.some((l) => l.port === e.port);
  for (const { name, port } of links) {
    if (!dns.some((e) => e.name === name) || !wire.some((e) => isLink(e) && e.port === port)) {
      throw new HarnessError(`the program never asked for the link to ${name} port ${port}`);
    }
  }
  const names = new Set([`start.${canary.name}`, `end.${canary.name}`, ...links.map((l) => l.name)]);
  const attempts = [
    ...dns.filter((e) => !e.ready && !names.has(e.name)).map((e) => `DNS query ${e.name}`),
    ...wire
      .filter((e) => !e.ready && !isLink(e))
      // The recorder logs these itself, with the name.
      .filter((e) => !(e.proto === 'udp' && e.dst === recorderIp && e.port === 53))
      .filter((e) => !(e.proto === 'udp' && e.dst === CANARY_IP && canary.ports.includes(e.port)))
      .map((e) => `${e.proto.toUpperCase()} to ${e.dst}${e.port ? ` port ${e.port}` : ''}`),
  ];
  return [...new Set(attempts)];
}

function sawCanary({ dns, wire }, canary, index) {
  const name = `${['start', 'end'][index]}.${canary.name}`;
  return (
    dns.some((e) => e.name === name) &&
    wire.some((e) => e.proto === 'udp' && e.dst === CANARY_IP && e.port === canary.ports[index])
  );
}

export function commands({ id, root, resolvConf, program, image = IMAGE, mounts = [] }) {
  const net = `${id}-net`;
  const names = { net, recorder: `${id}-recorder`, watch: `${id}-watch`, program: `${id}-program` };
  const caps = (...add) => ['--cap-drop', 'ALL', ...add.flatMap((c) => ['--cap-add', c])];
  const checkout = ['-v', `${root}:/work:ro`, '-v', `${resolvConf}:/etc/resolv.conf:ro`, '-w', '/work'];
  const shared = ['--network', `container:${names.watch}`, ...caps(), ...checkout];
  return {
    names,
    // inhibit_ipv4: the Docker host gets no address in this network, so it cannot be reached either.
    network: ['network', 'create', '--internal', '-o', 'com.docker.network.bridge.inhibit_ipv4=true', net],
    recorder: ['run', '-d', '--name', names.recorder, '--network', net, IMAGE, 'node', '/opt/privacy/dns.mjs'],
    address: ['inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', names.recorder],
    watch: (ip) => [
      'run', '-d', '--name', names.watch, '--network', net, '--user', '0:0',
      ...caps('NET_ADMIN', 'NET_RAW'), IMAGE, '/opt/privacy/watch', ip,
    ],
    canary: (name, port) => ['run', '--rm', ...shared, IMAGE, 'node', 'tools/privacy/standin.mjs', 'canary', name, `${port}`],
    create: ['create', '--init', '--name', names.program, ...shared, ...mounts.flatMap((m) => ['-v', m]), image, ...program],
    cleanup: [
      ['rm', '-f', names.program, names.watch, names.recorder],
      ['network', 'rm', net],
    ],
  };
}

async function waitFor(what, check, timeout = 10_000) {
  const deadline = Date.now() + timeout;
  while (!(await check())) {
    if (Date.now() > deadline) throw new HarnessError(`timed out waiting for ${what}`);
    await sleep(100);
  }
}

/**
 * Runs `program` and returns the list of what it tried to send (empty means it passes).
 * It must still be running after `seconds`, and is then stopped with SIGTERM. With `crash`, it must
 * first exit with an error and leave `crashFile`, and is then started again. With `done`, it is stopped once it has
 * printed that, at most `seconds` after its start. `image` and `mounts` are for a program that is not in the checkout.
 * `docker(args)` resolves to { status, stdout, stderr }.
 */
export async function runProgram({ docker, root, program, seconds = 5, crash = false, crashFile, done, links, image, mounts, id, timeout }) {
  id ??= `bd-privacy-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  if (!program?.length) throw new HarnessError('no program given');
  if (crash && !crashFile) throw new HarnessError('a crash run needs the path of the local crash file');
  const dir = mkdtempSync(join(tmpdir(), 'bd-privacy-'));
  const resolvConf = join(dir, 'resolv.conf');
  const c = commands({ id, root, resolvConf, program, image, mounts });
  const canary = { name: `${id}.canary.invalid`, ports: [40_001, 40_002] };

  const call = async (args) => {
    const result = await docker(args);
    if (result.status !== 0) throw new HarnessError(`docker ${args.join(' ')} failed: ${result.stderr}`);
    return result.stdout.trim();
  };
  const log = async (name) => parseLog(await call(['logs', name]));
  const logs = async () => ({ dns: await log(c.names.recorder), wire: await log(c.names.watch) });
  const ready = (name) => waitFor(`${name} to be ready`, async () => (await log(name)).some((e) => e.ready));
  const probe = async (index) => {
    await call(c.canary(`${['start', 'end'][index]}.${canary.name}`, canary.ports[index]));
    await waitFor('the canary in both logs', async () => sawCanary(await logs(), canary, index), timeout);
  };
  const running = async () => (await call(['inspect', '-f', '{{.State.Running}}', c.names.program])) === 'true';
  const output = async () => {
    const r = await docker(['logs', '--tail', '20', c.names.program]);
    return `${r.stdout}${r.stderr}`.trim();
  };
  const idle = async () => {
    await call(['start', c.names.program]);
    if (done) {
      const said = async () => !(await running()) || (await output()).includes(done);
      await waitFor(`the program to print "${done}"`, said, seconds * 1000);
    } else {
      await sleep(seconds * 1000);
    }
    if (!(await running())) {
      throw new HarnessError(`the program did not stay running${done ? '' : ` for ${seconds} s`}: ${await output()}`);
    }
    await call(['stop', '-t', '5', c.names.program]);
  };

  try {
    await call(c.network);
    await call(c.recorder);
    await ready(c.names.recorder);
    const recorderIp = await call(c.address);
    writeFileSync(resolvConf, `nameserver ${recorderIp}\n`);
    chmodSync(resolvConf, 0o644);
    await call(c.watch(recorderIp));
    await ready(c.names.watch);
    await probe(0);
    await call(c.create);
    if (crash) {
      await call(['start', c.names.program]);
      await waitFor('the program to crash', async () => !(await running()), seconds * 1000 + 10_000);
      const code = await call(['inspect', '-f', '{{.State.ExitCode}}', c.names.program]);
      if (code === '0') throw new HarnessError('the program exited with 0, so it did not crash');
      const copy = await docker(['cp', `${c.names.program}:${crashFile}`, join(dir, 'crash')]);
      if (copy.status !== 0) throw new HarnessError(`the crash left no local file at ${crashFile}`);
    }
    await idle();
    await probe(1);
    const { dns, wire } = await logs();
    return evaluate({ dns, wire, recorderIp, canary, links });
  } finally {
    for (const args of c.cleanup) await docker(args);
    rmSync(dir, { recursive: true, force: true });
  }
}
