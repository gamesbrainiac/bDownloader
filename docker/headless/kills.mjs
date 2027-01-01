// Downloads 50 files with docker/headless while the program is killed 20 times, and compares the files with the
// server's. Started by ./run, in a container on the host's network, with docker/fakehost up.
//
//   node kills.mjs PROGRAM CA STATE_FOLDER [SEED]
//
// The seed decides the files, the faults and the moments of the kills. Those moments are not exact, so the same
// seed gives the same plan, but not always the same failure.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, watch, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { relay } from './relay.mjs';

const [program, ca, folder, seedText] = process.argv.slice(2);
const KILLS = 20;
const FILES = 50;
const SPEED = 16_000_000;
const AT_ONCE = 3;
const PLAIN = 'http://127.0.0.1:18080';

const seed = Number(seedText || Math.floor(Math.random() * 2 ** 32));
console.log(`seed ${seed}`);
let word = seed >>> 0;
const random = () => { // mulberry32
  word = (word + 0x6d2b79f5) >>> 0;
  let t = word;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};
const between = (low, high) => Math.floor(low + random() * (high - low + 1));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

let failed = 0;
const check = (name, ok, got) => {
  if (!ok) failed += 1;
  console.log(ok ? `ok   ${name}${got === undefined ? '' : ` (${got})`}` : `FAIL ${name}: ${got}`);
};

// Every connection goes through this, to count what the servers send.
let sent = 0;
const through = async (port) => (await relay(port, (data) => { sent += data.length; })).address().port;
const servers = [
  `http://127.0.0.1:${await through(18080)}`, // native
  `https://localhost:${await through(18443)}`, // native, TLS 1.3
  `https://localhost:${await through(18444)}`, // curl, TLS 1.2
  `https://localhost:${await through(18449)}`, // curl, after alert 40
];

const SERVER_NAMES = ['plain HTTP', 'TLS 1.3', 'TLS 1.2', 'TLS 1.2 after alert 40'];

const FAULTS = ['', '', 'noetag', 'norange', 'nolength', 'wholefile', '', 'cut=300000&cut-times=2', '503=1&retry=1', ''];
const files = [];
for (let n = 0; n < FILES; n += 1) {
  const fault = FAULTS[n % FAULTS.length];
  const large = n % 5 === 1;
  // What cannot be continued starts again after each kill, so it has to be small enough to finish between two.
  const size = n === 7 ? 0 : large ? between(20_000_000, 40_000_000) : between(1, 6_000_000);
  // Every fourth wants a name that others want too.
  const name = n % 4 === 3 ? 'same.bin' : `f${n}.bin`;
  const path = `/files/${size}/${name}`;
  files.push({ size, name, large, target: fault ? `${path}?${fault}` : path, server: servers[between(0, 3)] });
}
const total = files.reduce((sum, file) => sum + file.size, 0);
const links = files.map((file) => `user ${file.server}${file.target}`);
links.push(`user ${servers[0]}/files/10/gone.bin?status=404`); // must not stop the others
links.push(`page ${servers[0]}/files/10/private.bin`); // a page's link may not reach this device, also after a restart
writeFileSync(join(folder, 'links'), `${links.join('\n')}\n`);

const state = join(folder, 'state');
const downloads = join(folder, 'downloads');
mkdirSync(downloads, { recursive: true });

const start = (...args) => {
  const child = spawn(program, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const run = { child, out: '', over: false };
  child.stdout.on('data', (data) => { run.out += data; });
  child.stderr.on('data', (data) => { run.out += data; });
  run.ended = new Promise((done) => child.on('close', (code, signal) => { run.over = true; done(code ?? signal); }));
  return run;
};
const log = async () => (await (await fetch(`${PLAIN}/log`)).json()).requests;
// Without the requests of `progressIsTrue`: `v=1` changes nothing, and marks them.
const asked = (requests) => requests.filter((request) => !request.target.endsWith('?v=1'));

const readList = () => {
  for (const name of ['downloads.json', 'downloads.previous.json']) {
    if (existsSync(join(state, name))) return JSON.parse(readFileSync(join(state, name), 'utf8')).data;
  }
  return { downloads: [] };
};
// Compares all that the saved list says is written with the server's file.
let compared = 0;
const progressIsTrue = async () => {
  for (const d of readList().downloads) {
    const ranges = d.progress.ranges;
    if (d.state.phase.Finished || ranges.length === 0 || !d.file_name) continue;
    const part = join(downloads, `${d.file_name}.part`);
    // It may have got its name since the last save.
    const path = existsSync(part) ? part : join(downloads, d.file_name);
    const file = files[d.id.n - 1];
    const here = readFileSync(path);
    const there = Buffer.from(await (await fetch(`${PLAIN}/files/${file.size}/${file.name}?v=1`)).arrayBuffer());
    for (const { start: from, end } of ranges) {
      compared += end - from;
      if (here.length < end || !here.subarray(from, end).equals(there.subarray(from, end))) return `${d.file_name} ${from}-${end}`;
    }
  }
  return '';
};

await fetch(`${PLAIN}/log/reset`);
const added = start('add', state, downloads, join(folder, 'links'));
if (await added.ended !== 0) throw new Error(`cannot add: ${added.out}`);

const began = Date.now();
const saved = []; // for each kill, what the list had of the files that can be continued, and the requests until then
const complete = []; // the files that had their name at a kill, and how many requests there were until then
const untrue = [];
let early = 0;
let duringSave = 0;
for (let kill = 0; kill < KILLS; kill += 1) {
  const run = start('run', state, ca, String(SPEED));
  await sleep(between(100, 2_200));
  if (kill % 2 === 1) {
    // At the next change in one of the folders, or up to 1.5 ms after it: while it saves, makes or names a file.
    const where = kill % 4 === 1 ? state : downloads;
    let watcher;
    await Promise.race([new Promise((seen) => { watcher = watch(where, seen); }), sleep(3_000), run.ended]);
    watcher.close();
    const until = process.hrtime.bigint() + BigInt(between(0, 1_500)) * 1000n;
    while (process.hrtime.bigint() < until);
  }
  if (run.over) early += 1;
  run.child.kill('SIGKILL');
  await run.ended;
  if (existsSync(join(state, 'downloads.tmp')) || !existsSync(join(state, 'downloads.json'))) duringSave += 1;
  const wrong = await progressIsTrue();
  if (wrong) untrue.push(`kill ${kill + 1}: ${wrong}`);
  const requests = asked(await log()).length;
  saved.push({
    requests,
    parts: readList().downloads
      .filter((d) => d.resumable && !d.state.phase.Finished)
      .map((d) => ({ target: files[d.id.n - 1]?.target, ranges: d.progress.ranges })),
  });
  for (const name of readdirSync(downloads)) {
    if (!name.endsWith('.part') && !complete.some((file) => file.name === name)) complete.push({ name, requests });
  }
}
const killing = Date.now() - began;
const last = start('run', state, ca, String(SPEED));
const timer = setTimeout(() => last.child.kill('SIGKILL'), 120_000);
const code = await last.ended;
clearTimeout(timer);
console.log(`${KILLS} kills in ${Math.round(killing / 1000)} s, ${duringSave} of them during a save, and ${Math.round((Date.now() - began) / 1000)} s in all`);

check('the program was running at every kill', early === 0, early === 0 ? undefined : `it had ended at ${early}`);
check('the last run ends by itself', code === 0, code === 0 ? undefined : `${code} ${last.out}`);
check('the saved progress was on the disk after every kill', untrue.length === 0, untrue.join(', ') || `${compared} bytes compared`);

const rows = last.out.split('\n').map((line) => line.split('\t')).filter((row) => row.length === 3);
const names = rows.map((row) => row[2]);
let same = 0;
for (let n = 0; n < FILES; n += 1) {
  const file = files[n];
  const expected = (await (await fetch(`${PLAIN}/sha256/${file.size}/${file.name}`)).text()).trim();
  const path = join(downloads, names[n] ?? '-');
  const got = rows[n]?.[1] === 'finished' && existsSync(path) ? readFileSync(path) : undefined;
  if (got && sha256(got) === expected) {
    same += 1;
    continue;
  }
  // The length and the first wrong byte tell a file that is cut off from one that is mixed up.
  let detail = rows[n]?.[1];
  if (got) {
    const there = Buffer.from(await (await fetch(`${PLAIN}/files/${file.size}/${file.name}?v=1`)).arrayBuffer());
    const wrong = there.findIndex((byte, at) => byte !== got[at]);
    detail = `${got.length} of ${there.length} bytes, the first wrong one is ${wrong < 0 ? there.length : wrong}`;
  }
  console.log(`     ${n + 1} ${file.target} from ${SERVER_NAMES[servers.indexOf(file.server)]}: ${names[n]}, ${detail}`);
}
check('every file is identical to the server\'s', same === FILES, `${same} of ${FILES}`);
check('a link that fails does not stop the others', rows[FILES]?.[1] === 'not found', rows[FILES]?.[1]);
check('a page\'s link is still one after the restarts', rows[FILES + 1]?.[1] === 'connection failed', rows[FILES + 1]?.[1]);
const left = readdirSync(downloads).filter((name) => !names.slice(0, FILES).includes(name));
check('no .part file and no second copy is left', left.length === 0, left.join(', ') || `${readdirSync(downloads).length} files`);

const requests = asked(await log());
const again = [];
for (const { name, requests: before } of complete) {
  const file = files[names.indexOf(name)];
  if (requests.slice(before).some((request) => request.target === file?.target)) again.push(name);
}
check('a file that has its name is not asked for again', again.length === 0, again.join(', ') || `${complete.length} files were complete before the last run`);

const repeated = [];
let continued = 0;
saved.forEach(({ requests: from, parts }, kill) => {
  const until = saved[kill + 1]?.requests;
  for (const { target, ranges } of parts) {
    for (const request of requests.slice(from, until).filter((one) => one.target === target)) {
      const [, start, end] = /^bytes=(\d+)-(\d*)$/.exec(request.range) ?? [null, '0', ''];
      const last = end === '' ? Infinity : Number(end);
      if (ranges.length > 0) continued += 1;
      if (ranges.some((range) => Number(start) < range.end && last >= range.start)) repeated.push(`kill ${kill + 1} ${target} ${request.range}`);
    }
  }
});
check('what was saved is not asked for again', repeated.length === 0 && continued > 0,
  repeated.join(', ') || `${continued} requests continued a file`);

// After a kill, the running downloads repeat what was not flushed, and what was flushed since the last save. Both are
// done once a second, and a tick can be 0.2 s late. What cannot be continued starts again. Then there is what was sent and never read: up to
// 4 MB for each of the 4 connections, in the buffers of the system and of the relay.
const whole = files.filter((file) => /norange|nolength|wholefile/.test(file.target)).map((file) => file.size);
const limit = total + KILLS * (AT_ONCE * 4 * 4_000_000 + 2.4 * SPEED);
check('the servers sent no more than the kills explain', sent <= limit,
  `${Math.round(sent / 1e6)} MB for ${Math.round(total / 1e6)} MB of files, and the limit is ${Math.round(limit / 1e6)} MB`);
if (Math.max(...whole) > 8 * 1024 * 1024) check('the files that start again are small', false, Math.max(...whole));

if (failed > 0) console.log(`Repeat it with: docker/headless/run ${seed}`);
else rmSync(downloads, { recursive: true });
console.log(`${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
