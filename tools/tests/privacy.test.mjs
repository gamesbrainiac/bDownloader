// "Nothing is collected by default". There is no Docker here, so these check how the harness reads
// the recorder's logs and which commands it builds, with a fake Docker. The real container run is
// scripts/privacy-test, which also tries the real app with --app.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HarnessError, runProgram } from '../privacy/harness.mjs';

const RECORDER = '172.30.0.2';

// Plays the Docker daemon. `sends(start)` is what the program's n-th start puts in the two logs.
function fakeDocker({ sends = () => [], exits = [], crashFile = true, deaf = false } = {}) {
  const calls = [];
  const dns = [{ ready: true }];
  const wire = [{ ready: true }];
  let starts = 0;
  const docker = async (args) => {
    calls.push(args);
    const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' });
    const lines = (log) => log.map((e) => JSON.stringify(e)).join('\n');
    const [verb] = args;
    if (verb === 'logs') return ok(lines(args.at(-1).endsWith('-recorder') ? dns : wire));
    if (verb === 'inspect') {
      if (args[2].includes('IPAddress')) return ok(RECORDER);
      if (args[2].includes('Running')) return ok(String(!exits[starts - 1]));
      return ok(String(exits[starts - 1]));
    }
    if (verb === 'cp') return crashFile ? ok() : { status: 1, stdout: '', stderr: 'no such file' };
    if (verb === 'run' && args.includes('canary') && !deaf) {
      const [name, port] = args.slice(-2);
      dns.push({ proto: 'dns', name, type: 1 });
      wire.push({ proto: 'udp', dst: RECORDER, port: 53 }, { proto: 'udp', dst: '192.0.2.1', port: Number(port) });
    }
    if (verb === 'start') {
      for (const entry of sends(++starts)) (entry.proto === 'dns' ? dns : wire).push(entry);
    }
    return ok();
  };
  return { docker, calls };
}

const run = (fake, options) =>
  runProgram({ docker: fake.docker, root: '/repo', program: ['app', '--flag'], seconds: 0.01, id: 't', ...options });

test('[privacy] First start', async () => {
  const quiet = fakeDocker();
  assert.deepEqual(await run(quiet), []);

  const line = (verb, end) => quiet.calls.find((a) => a[0] === verb && a.join(' ').includes(end)).join(' ');
  assert.match(line('network', 'create'), /--internal .*inhibit_ipv4=true/);
  const create = line('create', 'app');
  assert.match(create, /--network container:t-watch --cap-drop ALL -v \/repo:\/work:ro .* app --flag$/);
  assert.doesNotMatch(create, /--cap-add|--privileged/);
  assert.match(line('run', '/opt/privacy/watch'), /--cap-add NET_ADMIN --cap-add NET_RAW/);
  assert.match(line('run', '/opt/privacy/watch'), new RegExp(`watch ${RECORDER}$`));
  // The watcher runs before the program exists, and everything made is removed.
  assert.ok(quiet.calls.findIndex((a) => a.includes('t-watch')) < quiet.calls.findIndex((a) => a[0] === 'create'));
  assert.deepEqual(quiet.calls.slice(-2), [['rm', '-f', 't-program', 't-watch', 't-recorder'], ['network', 'rm', 't-net']]);

  const noisy = fakeDocker({
    sends: () => [
      { proto: 'tcp', dst: '1.1.1.1', port: 443 },
      { proto: 'tcp', dst: '1.1.1.1', port: 443 },
      { proto: 'udp', dst: '192.0.2.1', port: 9999 },
      { proto: 'arp', dst: '172.30.0.9', port: 0 },
    ],
  });
  assert.deepEqual(await run(noisy), ['TCP to 1.1.1.1 port 443', 'UDP to 192.0.2.1 port 9999', 'ARP to 172.30.0.9']);

  // A recorder that hears nothing, or a program that does not stay up, is not a pass.
  await assert.rejects(runProgram({ docker: fakeDocker({ deaf: true }).docker, root: '/repo', program: ['app'], timeout: 200 }), /canary/);
  await assert.rejects(run(fakeDocker({ exits: [127] })), /did not stay running/);
  await assert.rejects(run(fakeDocker(), { program: [] }), HarnessError);
});

test('[privacy] No silent update check', async () => {
  const checks = fakeDocker({
    sends: () => [
      { proto: 'dns', name: 'updates.example.test', type: 1 },
      { proto: 'tcp', dst: RECORDER, port: 443 },
    ],
  });
  assert.deepEqual(await run(checks), ['DNS query updates.example.test', `TCP to ${RECORDER} port 443`]);
});

test('[privacy] Crash', async () => {
  const crash = { crash: true, crashFile: '/tmp/crash.log' };
  const quiet = fakeDocker({ exits: [134] });
  assert.deepEqual(await run(quiet, crash), []);
  assert.equal(quiet.calls.filter((a) => a[0] === 'start').length, 2);
  assert.ok(quiet.calls.some((a) => a[0] === 'cp' && a[1] === 't-program:/tmp/crash.log'));

  const reports = fakeDocker({ exits: [134], sends: (n) => (n === 2 ? [{ proto: 'dns', name: 'crash.test', type: 1 }] : []) });
  assert.deepEqual(await run(reports, crash), ['DNS query crash.test']);

  await assert.rejects(run(fakeDocker({ exits: [134], crashFile: false }), crash), /no local file/);
  await assert.rejects(run(fakeDocker({ exits: ['0'] }), crash), /did not crash/);
});

test('a session may ask for the links that the user added, and for nothing else', async () => {
  const links = [{ name: 'added.test', port: 8080 }];
  const link = [{ proto: 'dns', name: 'added.test', type: 1 }, { proto: 'tcp', dst: RECORDER, port: 8080 }];
  assert.deepEqual(await run(fakeDocker({ sends: () => link }), { links }), []);
  const more = [
    { proto: 'dns', name: 'other.test', type: 1 },
    { proto: 'tcp', dst: RECORDER, port: 443 },
    { proto: 'tcp', dst: '1.1.1.1', port: 8080 },
  ];
  assert.deepEqual(await run(fakeDocker({ sends: () => [...link, ...more] }), { links }), [
    'DNS query other.test', `TCP to ${RECORDER} port 443`, 'TCP to 1.1.1.1 port 8080',
  ]);
  // A session that never got as far as the link proves nothing.
  await assert.rejects(run(fakeDocker(), { links }), /never asked for the link/);
  await assert.rejects(run(fakeDocker({ sends: () => link.slice(0, 1) }), { links }), /never asked for the link/);
});

test('a program of another image gets its files, and is stopped when it says that it is done', async () => {
  const fake = fakeDocker();
  const docker = async (args) =>
    args[0] === 'logs' && args.at(-1) === 't-program' ? { status: 0, stdout: 'session: done\n', stderr: '' } : fake.docker(args);
  const options = { image: 'app-image', mounts: ['/a:/app:ro'], done: 'session: done', seconds: 1 };
  assert.deepEqual(await run({ docker }, options), []);
  assert.match(fake.calls.find((a) => a[0] === 'create').join(' '), /-v \/a:\/app:ro app-image app --flag$/);
  await assert.rejects(run(fakeDocker(), { ...options, done: 'never', seconds: 0.3 }), /timed out waiting for the program to print/);
});
