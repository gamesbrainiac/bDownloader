// Runs every case in rounds and writes a line for each result. Started by ./run, which builds and installs what it needs.
//
//   node bench.mjs --program FILE --fakehost FILE --jd FOLDER|standin --out FOLDER --work FOLDER
//                  [--rounds N] [--minutes M] [--quick]
//
// A round has each case once. A round that would not end within `minutes` is not begun, so each case has as many results.
// Exit: 0 all was measured and every file was right, 1 something was not, 2 could not run.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, release, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { BDownloader } from './apps/bdownloader.mjs';
import { JDownloader } from './apps/jdownloader.mjs';
import { ENTRIES, IDLE_LINKS, IDLE_ROUNDS, LIMITS, LOADS, NETWORKS, load } from './cases.mjs';
import { Meter } from './meter.mjs';
import { Server } from './server.mjs';
import { now, sleep, until } from './tools.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { values: options } = parseArgs({
  options: {
    program: { type: 'string' }, fakehost: { type: 'string' }, jd: { type: 'string' }, out: { type: 'string' }, work: { type: 'string' },
    rounds: { type: 'string', default: '10' }, minutes: { type: 'string', default: '290' }, quick: { type: 'boolean', default: false },
  },
});
const rounds = Number(options.rounds);
const quick = options.quick;
const standin = options.jd === 'standin';
if (!(rounds >= 1) || !(Number(options.minutes) > 0) || !options.program || !options.fakehost || !options.jd || !options.out || !options.work) {
  console.error('bench: see the first lines of bench.mjs');
  process.exit(2);
}
if (cpus().length < 4) {
  console.error('bench: needs 4 processors, 2 for the app and 2 for the server');
  process.exit(2);
}
const work = resolve(options.work);
const downloads = join(work, 'downloads');
const results = join(resolve(options.out), 'results.jsonl');
mkdirSync(downloads, { recursive: true });
mkdirSync(resolve(options.out), { recursive: true });
writeFileSync(results, '');

let failed = 0;
const write = (row) => appendFileSync(results, `${JSON.stringify(row)}\n`);
const problem = (where, error) => {
  failed += 1;
  write({ kind: 'problem', ...where, why: error.message });
  console.log(`FAIL ${Object.values(where).join(', ')}: ${error.message}`);
};

const APPS = { bdownloader: BDownloader, jdownloader: JDownloader };
const name = `bd-bench-${process.pid}`;
const adapter = (entry) => new APPS[entry.app]({
  name: `${name}-app`, network: name, limits: LIMITS, settings: entry.settings, downloads,
  program: resolve(options.program), folder: standin ? 'standin' : resolve(options.jd), work: join(work, entry.id),
});

// ---- one run ----

const hashes = new Map();
const sha256 = (path) => new Promise((done, wrong) => {
  const hash = createHash('sha256');
  createReadStream(path, { highWaterMark: 1 << 20 }).on('data', (data) => hash.update(data)).on('end', () => done(hash.digest('hex'))).on('error', wrong);
});
const below = (folder) => existsSync(folder) ? readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()) : [];
/** Whether the folder has these files with their last names and sizes, and nothing else. An app may make a folder in it. */
const isDone = (folder, files) => {
  const found = below(folder);
  return found.length === files.length && found.every((e) => !e.name.endsWith('.part')) &&
    files.every((file) => { const e = found.find((f) => f.name === file.name); return e && statSync(join(e.parentPath, e.name)).size === file.size; });
};
async function check(folder, files) {
  const found = new Map(below(folder).map((e) => [e.name, join(e.parentPath, e.name)]));
  for (const file of files) {
    if (await sha256(found.get(file.name)) !== hashes.get(`${file.size}/${file.name}`)) throw new Error(`${file.name} differs from the server's`);
  }
}

let server;
let count = 0;
const rest = (folder) => rmSync(join(downloads, folder), { recursive: true, force: true });
const linksOf = (folder, files) => files.map((file) => ({ url: server.url(folder, file), folder }));

async function oneRun(app, files, opened) {
  const folder = `run-${++count}`;
  const warm = app.constructor.warm;
  try {
    await app.give(linksOf(folder, files));
    spawnSync('sync');
    await server.resetPeak();
    let meter;
    if (warm) (meter = await Meter.of(app.name)).start();
    const from = now();
    await app.go();
    // A process of its own: everything that its container has used is this run's.
    if (!warm) (meter = await Meter.of(app.name)).start(0);
    try {
      await until('all files are there', quick ? 120 : 900, () => isDone(join(downloads, folder), files), 20);
      const done = now();
      if (!warm) await app.ended();
      await sleep(2000);
      const load = meter.read();
      await server.quiet(folder);
      const answers = server.answersFor(folder, from - 1);
      const seen = await server.seen();
      // The times come from the front's log, so nothing may be missing in it.
      if (seen.requests !== answers.length) throw new Error(`the log has ${answers.length} of ${seen.requests} answers`);
      const first = Math.min(...answers.map((a) => a.begin));
      const size = files.reduce((sum, file) => sum + file.size, 0);
      const time = (Math.max(...answers.map((a) => a.end)) - first) / 1000;
      const row = {
        time_s: time, until_done_s: (done - from) / 1000, megabit_s: (size * 8) / 1e6 / time, ...load,
        requests: answers.length, peak_connections: seen.peak, sent: answers.reduce((sum, a) => sum + a.bytes, 0), size,
      };
      if (opened) row.start_s = (first - opened) / 1000;
      await check(join(downloads, folder), files);
      return row;
    } finally {
      meter.stop();
    }
  } finally {
    rest(folder);
  }
}

/** An app is opened, runs the case, and is closed. Where the network is fast, the first run after the start counts as `cold`. */
async function block(where, entry, files, shape) {
  const app = adapter(entry);
  try {
    const opened = now();
    await app.open();
    const ready = (now() - opened) / 1000;
    if (where.network === 'fast') {
      const row = await oneRun(app, files, opened);
      write({ kind: 'run', ...where, state: 'cold', ready_s: app.constructor.warm ? ready : undefined, ...row, used: app.used });
    } else if (app.constructor.warm) {
      // Java gets faster as it runs. This run does not count, and the network would only make it longer.
      await server.shape({});
      await oneRun(app, load('small', 'fast', quick).slice(0, 200));
      await server.shape(shape);
    }
    const row = await oneRun(app, files);
    write({ kind: 'run', ...where, state: 'repeated', ...row, used: app.used });
    console.log(`ok   ${Object.values(where).join(', ')}: ${row.time_s.toFixed(2)} s, ${row.cpu_s.toFixed(2)} s of processor time`);
  } finally {
    await app.close();
  }
}

// ---- other measurements ----

/** The bytes that the server has sent, from the kernel. */
const sentBytes = () => Number(/^\s*eth0:\s*(.*)$/m.exec(readFileSync(`/proc/${server.pid}/net/dev`, 'utf8'))[1].split(/\s+/)[8]);

/** Killed half way: what is downloaded twice. */
async function killed(where, entry, network) {
  const files = load('large', network, quick);
  const folder = `run-${++count}`;
  const app = adapter(entry);
  try {
    await app.open();
    await app.give(linksOf(folder, files));
    const before = sentBytes();
    const from = now();
    await app.go();
    await until('half of it is there', 600, () => sentBytes() - before > files[0].size / 2, 5);
    await app.kill();
    await sleep(500);
    const again = now();
    await app.resume();
    await until('all files are there', 900, () => isDone(join(downloads, folder), files), 20);
    const done = now();
    await server.quiet(folder);
    const sent = server.answersFor(folder, from - 1).reduce((sum, a) => sum + a.bytes, 0);
    await check(join(downloads, folder), files);
    write({ kind: 'killed', ...where, twice: sent - files[0].size, size: files[0].size, until_done_s: (done - again) / 1000 });
    console.log(`ok   ${Object.values(where).join(', ')}: ${((sent - files[0].size) / 1e6).toFixed(1)} MB twice`);
  } finally {
    await app.close();
    rest(folder);
  }
}

async function idle(where, entry, links) {
  const app = adapter(entry);
  try {
    await app.idle(linksOf('run-0', Array.from({ length: links }, (_, n) => ({ size: 100_000, name: `idle${n}.bin` }))));
    await sleep(quick ? 2000 : 30_000);
    const meter = await Meter.of(app.name);
    meter.start();
    const seconds = quick ? 3 : 60;
    await sleep(seconds * 1000);
    const { cpu_s: cpu, memory_now: memory } = meter.read();
    meter.stop();
    write({ kind: 'idle', ...where, cpu_percent: (100 * cpu) / seconds, memory });
    console.log(`ok   ${Object.values(where).join(', ')}: ${((100 * cpu) / seconds).toFixed(2)}% of a processor, ${(memory / 1e6).toFixed(0)} MB`);
  } finally {
    await app.close();
  }
}

// ---- the benchmark ----

function disk() {
  const path = join(downloads, 'disk');
  const from = now();
  spawnSync('dd', ['if=/dev/zero', `of=${path}`, 'bs=1M', `count=${quick ? 100 : 3000}`, 'conv=fdatasync'], { stdio: 'ignore' });
  const speed = statSync(path).size / ((now() - from) / 1000);
  rmSync(path);
  return speed;
}

const turned = (list, by) => list.map((_, n) => list[(n + by) % list.length]);
const began = now();
try {
  server = await Server.start(name, resolve(options.fakehost), here);
  write({ kind: 'machine', standin, quick, processor: cpus()[0].model, processors: cpus().length, memory: totalmem(), linux: release(), limits: LIMITS, disk_bytes_s: disk() });
  const networks = [];
  for (const [id, shape] of Object.entries(NETWORKS)) {
    try {
      await server.shape(shape);
      const { found, problems } = await server.measure(shape, 'eclipse-temurin@sha256:29a28010cbba870b62ada5c495c258393aef8476c9ba886059de4901024bbd6b', LIMITS);
      write({ kind: 'network', network: id, wanted: shape, ...found });
      console.log(`note the ${id} network: ${JSON.stringify(found)}`);
      if (problems.length) throw new Error(`the network is not as it should be: ${problems.join(', ')}`);
      networks.push(id);
    } catch (error) {
      // Its cases are left out: numbers from another network than the named one would be wrong.
      problem({ network: id }, new Error(error.stderr?.trim() || error.message));
    }
  }
  await server.shape({});
  for (const network of networks) {
    for (const file of LOADS.flatMap((l) => load(l, network, quick)).concat(load('small', 'fast', quick))) {
      const key = `${file.size}/${file.name}`;
      if (!hashes.has(key)) hashes.set(key, await server.sha256(file));
    }
  }

  let longest = 0;
  for (let round = 1; round <= rounds; round += 1) {
    const roundBegan = now();
    if ((roundBegan - began + longest) / 60_000 > Number(options.minutes)) {
      console.log(`note stopped after ${round - 1} rounds, because the time is over`);
      break;
    }
    // Each round begins with another app, so that none always comes after the same one.
    const entries = turned(ENTRIES, round - 1);
    const attempt = async (where, work) => {
      try {
        await work();
      } catch (error) {
        problem({ round, ...where }, error);
      }
    };
    for (const network of networks) {
      await server.shape(NETWORKS[network]);
      for (const kind of LOADS) {
        for (const entry of entries) {
          const where = { round, network, load: kind, entry: entry.id };
          await attempt(where, () => block(where, entry, load(kind, network, quick), NETWORKS[network]));
          await server.shape(NETWORKS[network]);
        }
      }
    }
    const network = networks.includes('slow') ? 'slow' : networks[0];
    if (network) {
      await server.shape(NETWORKS[network]);
      for (const entry of entries) {
        const where = { round, network, load: 'killed half way', entry: entry.id };
        await attempt(where, () => killed(where, entry, network));
      }
    }
    await server.shape({});
    if (round <= IDLE_ROUNDS) {
      for (const links of IDLE_LINKS) {
        // The settings of connections change nothing while none is open.
        for (const entry of entries.filter((e) => e.settings)) {
          const where = { round, links, entry: entry.id };
          await attempt(where, () => idle(where, entry, quick ? links / 10 : links));
        }
      }
    }
    write({ kind: 'round', round, minutes: (now() - roundBegan) / 60_000 });
    longest = Math.max(longest, now() - roundBegan);
  }
} catch (error) {
  console.error(`bench: ${error.stderr?.trim() || error.message}`);
  process.exitCode = 2;
} finally {
  await server?.stop();
}
process.exitCode ??= failed ? 1 : 0;
console.log(failed ? `bench: ${failed} problems` : 'bench: all measured');
