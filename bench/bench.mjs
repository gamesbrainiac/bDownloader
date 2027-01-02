// Runs every case in rounds and writes a line for each result. Started by ./run, which builds and installs what it needs.
//
//   node bench.mjs --program FILE --fakehost FILE --image DESKTOP --jd FOLDER|standin --out FOLDER --work FOLDER
//                  [--rounds N] [--minutes M] [--quick]
//
// A round has each case once. A round that would not end within `minutes` is not begun, so each case has as many results.
// Exit: 0 every case has enough good rounds (see tooFew in rounds.mjs), 1 one has not, 2 could not run.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, release, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { BDownloader } from './apps/bdownloader.mjs';
import { JDownloader } from './apps/jdownloader.mjs';
import { ENTRIES, HEADLESS_ROUNDS, IDLE_LINKS, IDLE_ROUNDS, LIMITS, LOADS, NETWORKS, load } from './cases.mjs';
import { Meter } from './meter.mjs';
import { requestLines, tooFew, twice } from './rounds.mjs';
import { CONGESTION, Server } from './server.mjs';
import { now, sleep, until } from './tools.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { values: options } = parseArgs({
  options: {
    program: { type: 'string' }, image: { type: 'string' }, fakehost: { type: 'string' }, jd: { type: 'string' }, out: { type: 'string' }, work: { type: 'string' },
    rounds: { type: 'string', default: '10' }, minutes: { type: 'string', default: '290' }, quick: { type: 'boolean', default: false },
  },
});
const rounds = Number(options.rounds);
const quick = options.quick;
const standin = options.jd === 'standin';
if (!(rounds >= 1) || !(Number(options.minutes) > 0) || !options.program || !options.fakehost || !options.image || !options.jd || !options.out || !options.work) {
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
const cases = [];
const write = (row) => appendFileSync(results, `${JSON.stringify(row)}\n`);
const problem = (where, error, attempt) => {
  failed += 1;
  write({ kind: 'problem', ...where, attempt, why: error.message, found: error.found });
  console.log(`FAIL ${Object.values(where).join(', ')}: ${error.message}${error.found ? `\n     ${JSON.stringify(error.found)}` : ''}`);
};
const outcome = (where, how, why) => {
  const row = { kind: 'case', ...where, outcome: how, why };
  cases.push(row);
  write(row);
};

/** The log has to be enough to find the cause: every request of the failed attempt, with what was done in between. */
async function evidence(began, error) {
  await server.hangUp().catch(() => {});
  await sleep(500);
  const lines = requestLines(server.answers.filter((a) => a.path !== '/health'), began, error.marks);
  const asked = await server.seen().then((seen) => `the server has ${seen.requests} requests since the last reset, ${seen.open} open`, () => 'the server does not answer');
  const shown = lines.length > 60 ? [...lines.slice(0, 20), `... ${lines.length - 60} lines left out`, ...lines.slice(-40)] : lines;
  console.log([`     ${asked}; the front logged:`, ...shown.map((line) => `     ${line}`)].join('\n'));
}

const APPS = { bdownloader: BDownloader, jdownloader: JDownloader };
const name = `bd-bench-${process.pid}`;
const adapter = (entry) => new APPS[entry.app]({
  name: `${name}-app`, network: name, limits: LIMITS, settings: entry.settings, headful: entry.headful, downloads,
  image: options.image, pictures: join(resolve(options.out), 'pictures'), requests: async () => (await server.seen()).requests,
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
const linksOf = (folder, files) => files.map((file) => ({ url: server.url(folder, file), folder }));

/** Hands the links over, and waits until the program and the server are done with that: nothing of it is part of a run. */
async function hand(app, folder, files) {
  await app.collect(linksOf(folder, files));
  await server.quiet();
  spawnSync('sync');
  await server.resetPeak();
  // After the reset, and with nothing on its way: what begins from here on is counted by the server and in the front's log.
  return now();
}

async function oneRun(app, files) {
  const folder = `run-${++count}`;
  const warm = app.constructor.warm;
  const marks = {};
  try {
    const since = marks['the links are looked at, and counting begins'] = await hand(app, folder, files);
    let meter;
    if (warm) (meter = await Meter.of(app.name)).start();
    // The screen's own use, which is counted for nobody.
    const screen = app.display && await Meter.of(app.display.name);
    screen?.start();
    // When the server last sent data, for an answer that does not end.
    let sentBefore = server.sentBytes();
    let lastSent = since;
    const watch = setInterval(() => {
      const bytes = server.sentBytes();
      if (bytes - sentBefore > 1000) lastSent = now();
      sentBefore = bytes;
    }, 10);
    const was = await app.queue();
    const from = marks['told to start'] = now();
    await app.go();
    // A process of its own: everything that its container has used is this run's.
    if (!warm) (meter = await Meter.of(app.name)).start(0);
    try {
      await until('all files are there', quick ? 120 : 900, () => isDone(app.saves(folder), files), 20);
      const done = marks['all files are there'] = now();
      // Not later: what the server sends when a connection is ended is no part of the download.
      clearInterval(watch);
      if (!warm) await app.ended();
      await sleep(2000);
      const load = meter.read();
      if (screen) {
        const used = screen.read();
        Object.assign(load, { display_cpu_s: used.cpu_s, display_memory: used.memory_peak });
      }
      // The times come from the front's log, so nothing may be missing in it.
      const { answers: all, peak, held, evidence } = await server.complete(since);
      if (held.length) console.log(`note ${held.length} answers were still open when the files were there: ${JSON.stringify(evidence)}`);
      const answers = all.filter((a) => a.path.startsWith(`/${folder}/files/`));
      // An answer that was ended here has no end of its own: then the last data that the server sent counts.
      const ends = answers.filter((a) => !held.includes(a)).map((a) => a.end);
      if (held.length) ends.push(lastSent);
      const first = Math.min(...answers.map((a) => a.begin));
      const size = files.reduce((sum, file) => sum + file.size, 0);
      const time = (Math.max(...ends) - first) / 1000;
      // A program that asks for a file before it is told to is timed from then: `first` is then before `from`.
      const early = first < from - 1;
      if (early) console.log(`note it asked for files ${((from - first) / 1000).toFixed(3)} s before it was told to start`);
      const row = {
        early, was, time_s: time, until_done_s: (done - (early ? first : from)) / 1000, megabit_s: (size * 8) / 1e6 / time, ...load,
        requests: answers.length, held: held.length, peak_connections: peak, sent: answers.reduce((sum, a) => sum + a.bytes, 0), size,
      };
      // Fewer bytes than the files have would mean that not all of them came from the server.
      if (row.sent < size) throw new Error(`the server sent ${row.sent} of ${size} bytes`);
      await check(app.saves(folder), files);
      return row;
    } catch (error) {
      error.marks = { ...marks, 'given up': now() };
      throw error;
    } finally {
      clearInterval(watch);
      meter.stop();
      screen?.stop();
    }
  } finally {
    app.clear(folder);
  }
}

/** A picture of the first window of each that was measured, so that one can see what was. */
const pictured = new Set();
async function picture(app, entry) {
  if (pictured.has(entry.id)) return;
  pictured.add(entry.id);
  await app.picture(entry.id);
}

/** An app is opened, runs the case, and is closed. Where the network is fast, the first run after the start counts as `cold`. */
async function block(where, entry, files, shape) {
  const app = adapter(entry);
  const rows = [];
  try {
    await app.open();
    const ready = (app.readyAt - app.started) / 1000;
    if (where.network === 'fast') {
      const row = await oneRun(app, files);
      rows.push({ kind: 'run', ...where, state: 'cold', ready_s: ready, ...row, used: app.used, window: app.window });
    } else if (app.constructor.warm) {
      // Java gets faster as it runs. This run does not count, and the network would only make it longer.
      await server.shape({});
      await oneRun(app, load('small', 'fast', quick).slice(0, 200));
      await server.shape(shape);
    }
    const row = await oneRun(app, files);
    await picture(app, entry);
    rows.push({ kind: 'run', ...where, state: 'repeated', ...row, used: app.used, window: app.window });
    rows.forEach(write);
    console.log(`ok   ${Object.values(where).join(', ')}: ${row.time_s.toFixed(2)} s, ${row.cpu_s.toFixed(2)} s of processor time`);
  } finally {
    await app.close();
  }
}

// ---- other measurements ----

/** How long each program has its links before they start, so that it can have saved its list when it is killed. */
const SETTLE_S = 30;
/** How long a program that was started again has to go on by itself, before its user presses start. The same for all. */
const GO_ON_S = 30;

/** Whether `test` comes true within `seconds`. */
const within = (seconds, test) => until('', seconds, test, 20).then(() => true, () => false);

/** Killed half way: what is downloaded twice, and whether it goes on by itself. */
async function killed(where, entry, network) {
  // Its full size also in a quick run: a small file is done before a program has saved anything.
  const files = load('large', network, false);
  const folder = `run-${++count}`;
  const app = adapter(entry);
  let watch;
  let into;
  try {
    await app.open();
    into = app.saves(folder);
    const since = await hand(app, folder, files);
    const before = server.sentBytes();
    await app.queue();
    // Time for it to save its list. One that downloads without being told to does not wait for that.
    const early = await within(SETTLE_S, () => server.sentBytes() - before > 1_000_000);
    if (early) console.log('note it downloaded before it was told to start');
    else await app.go();
    await until('half of it is there', 600, () => server.sentBytes() - before > files[0].size / 2, 5);
    await app.kill();
    await sleep(500);
    if (isDone(into, files)) throw new Error('it had all before it was killed');
    const said = async (when) => app.saved(when).catch((error) => ({ unreadable: String(error.message).slice(0, 100) }));
    let saved = await said('killed');
    const atKill = server.sentBytes();
    // Watched from before the start: a program may go on before it can be asked anything.
    let went;
    watch = setInterval(() => { if (!went && (server.sentBytes() - atKill > 64_000 || isDone(into, files))) went = now(); }, 10);
    const again = now();
    let pressed = false;
    try {
      await app.resume();
      saved ??= await said('restarted');
      if (!(await within(GO_ON_S, () => went))) {
        pressed = true;
        await app.press();
        await until('it goes on after start was pressed', 60, () => went);
      }
      // It is given up when nothing more comes, and in any case after 10 minutes.
      let sent = server.sentBytes();
      let moved = now();
      const end = now() + 600_000;
      await until('all files are there', 660, () => {
        if (isDone(into, files)) return true;
        if (server.sentBytes() - sent > 64_000) [sent, moved] = [server.sentBytes(), now()];
        if (now() - moved > 60_000) throw new Error('not all files are there, and nothing more has come for 60 s');
        if (now() > end) throw new Error('not all files are there within 600 s');
        return false;
      }, 20);
    } catch (error) {
      error.found = {
        pressed, saved, sent_since_kill: server.sentBytes() - atKill,
        on_disk: below(into).map((e) => ({ name: e.name, bytes: statSync(join(e.parentPath, e.name)).size })).slice(0, 5),
        app: await app.state().catch((wrong) => wrong.message),
      };
      throw error;
    }
    const done = now();
    const { answers } = await server.complete(since);
    const sent = answers.filter((a) => a.path.startsWith(`/${folder}/files/`)).reduce((sum, a) => sum + a.bytes, 0);
    await check(into, files);
    write({
      kind: 'killed', ...where, early, twice: sent - files[0].size, size: files[0].size, pressed, saved,
      goes_on_s: (went - again) / 1000, until_done_s: (done - went) / 1000,
    });
    console.log(`ok   ${Object.values(where).join(', ')}: ${((sent - files[0].size) / 1e6).toFixed(1)} MB twice, ` +
      `${pressed ? 'after start was pressed' : 'by itself'}`);
  } finally {
    clearInterval(watch);
    await app.close();
    if (into) app.clear(folder);
  }
}

async function idle(where, entry) {
  const app = adapter(entry);
  try {
    await app.idle(linksOf('run-0', Array.from({ length: where.links }, (_, n) => ({ size: 100_000, name: `idle${n}.bin` }))));
    await sleep(quick ? 2000 : 30_000);
    await server.resetPeak();
    const meter = await Meter.of(app.name);
    const screen = app.display && await Meter.of(app.display.name);
    meter.start();
    screen?.start();
    const seconds = quick ? 3 : 60;
    await sleep(seconds * 1000);
    const { cpu_s: cpu, memory_now: memory } = meter.read();
    const resident = meter.resident();
    meter.stop();
    // Numbers of a program that has ended, has lost its links or downloads would not be those of one that waits.
    await app.still(where.links);
    const { requests } = await server.seen();
    if (requests) throw new Error(`the server was asked ${requests} times while nothing should happen`);
    const used = screen?.read();
    screen?.stop();
    await picture(app, { id: `idle-${where.entry}-${where.links}` });
    write({ kind: 'idle', ...where, cpu_percent: (100 * cpu) / seconds, memory, resident,
      display_cpu_percent: used && (100 * used.cpu_s) / seconds, window: app.window });
    console.log(`ok   ${Object.values(where).join(', ')}: ${((100 * cpu) / seconds).toFixed(2)}% of a processor, ` +
      `${(memory / 1e6).toFixed(1)} MB, ${(resident / 1e6).toFixed(1)} MB with program files`);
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
  write({ kind: 'machine', standin, quick, congestion: CONGESTION, processor: cpus()[0].model, processors: cpus().length, memory: totalmem(), linux: release(), limits: LIMITS, disk_bytes_s: disk() });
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
    for (const file of LOADS.flatMap((l) => load(l, network, quick)).concat(load('small', 'fast', quick), network === 'slow' ? load('large', 'slow', false) : [])) {
      const key = `${file.size}/${file.name}`;
      if (!hashes.has(key)) hashes.set(key, await server.sha256(file));
    }
  }

  let longest = 0;
  const down = new Set();
  for (let round = 1; round <= rounds; round += 1) {
    const roundBegan = now();
    if ((roundBegan - began + longest) / 60_000 > Number(options.minutes)) {
      console.log(`note stopped after ${round - 1} rounds, because the time is over`);
      write({ kind: 'stopped', after: round - 1, wanted: rounds });
      break;
    }
    // Each round begins with another app, so that none always comes after the same one.
    const entries = turned(ENTRIES, round - 1).filter((e) => e.headful || round <= HEADLESS_ROUNDS);
    // A case that fails is tried once more. A program that did not come up once would cost minutes in every case: its
    // others are left out. `shape` is the network that each attempt begins with.
    const attempt = async (where, shape, work) => {
      const entry = ENTRIES.find((e) => e.id === where.entry);
      const kind = `${entry.app} ${entry.headful ? 'with' : 'without'} a window`;
      if (down.has(kind)) return outcome(where, 'missing', `${kind} did not come up`);
      let why;
      let began;
      const how = await twice(async () => {
        await server.shape(shape);
        began = now();
        await work();
      }, async (error, nth) => {
        why = error.message;
        problem(where, error, nth);
        await evidence(began, error);
        if (error.notUp) {
          down.add(kind);
          console.log(`note ${kind} did not come up: every other case of it is left out in this run`);
        } else if (nth === 1) {
          console.log(`note ${Object.values(where).join(', ')} is tried once more`);
        }
      });
      outcome(where, how, why);
    };
    // A network that is not as it should be has every one of its cases missing.
    const without = (where, network) => outcome(where, 'missing', `the ${network} network was not as it should be`);
    for (const network of Object.keys(NETWORKS)) {
      for (const kind of LOADS) {
        for (const entry of entries) {
          const where = { round, network, load: kind, entry: entry.id };
          if (!networks.includes(network)) without(where, network);
          else await attempt(where, NETWORKS[network], () => block(where, entry, load(kind, network, quick), NETWORKS[network]));
        }
      }
    }
    // Only there is half way a moment that can be met.
    if ('slow' in NETWORKS) {
      for (const entry of entries) {
        const where = { round, network: 'slow', load: 'killed half way', entry: entry.id };
        if (!networks.includes('slow')) without(where, 'slow');
        else await attempt(where, NETWORKS.slow, () => killed(where, entry, 'slow'));
      }
    }
    if (round <= IDLE_ROUNDS) {
      // A quick run has a tenth of the links, and says so.
      for (const links of IDLE_LINKS.map((n) => (quick ? n / 10 : n))) {
        // The settings of connections change nothing while none is open.
        for (const entry of entries.filter((e) => e.settings)) {
          const where = { round, links, entry: entry.id };
          await attempt(where, {}, () => idle(where, entry));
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
// Failed attempts do not fail the run, as long as every case has enough good rounds.
const short = tooFew(cases);
for (const { good, needed, planned, ...where } of short) {
  console.log(`FAIL too few rounds for ${Object.values(where).join(', ')}: ${good} of ${planned} are good, and ${needed} are needed`);
}
process.exitCode ??= short.length || !cases.length ? 1 : 0;
console.log(`bench: ${failed ? `${failed} problems` : 'all measured'}${short.length ? `, and ${short.length} cases have too few rounds` : ''}`);
