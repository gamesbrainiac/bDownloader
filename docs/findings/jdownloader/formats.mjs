// What JDownloader writes, told in the log. jdownloader-formats.yml runs it on a GitHub runner,
// after docker/jdownloader/install.sh. The log is public: everything printed goes through
// shape.mjs. A question that fails does not stop the next one.
//   node docs/findings/jdownloader/formats.mjs <installed folder> <work folder>
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { hostname, userInfo } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { json, safeKey, safeName, scrub, shape, unzip } from './shape.mjs';

const NODE_IMAGE = 'node@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e';
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..', '..');
const jd = resolve(process.argv[2]);
const data = resolve(process.argv[3], 'data');
mkdirSync(join(data, 'dl'), { recursive: true });

const JD = `bd-jd-${process.pid}`;
const HELPER = `${JD}-helper`;
const results = [];
const secrets = [hostname(), userInfo().username === 'root' ? '' : userInfo().username];

// After one start without an answer, the later ones wait less, so that the run still ends in time.
let readySeconds = 120;
const out = (line) => console.log(scrub(line, secrets));
function say(answer, question, detail = '') {
  results.push([answer, question, detail]);
  out(`${answer.padEnd(5)} ${question}${detail ? `: ${detail}` : ''}`);
}

const docker = (...args) => spawnSync('docker', args, { encoding: 'utf8', timeout: 240_000, maxBuffer: 1 << 26 });

function agent(step) {
  const run = docker('exec', '-e', `JD_READY_SECONDS=${readySeconds}`, HELPER, 'node', '/agent/agent.mjs', step);
  for (const line of (run.stdout ?? '').split('\n')) {
    const message = json(Buffer.from(line));
    if (message?.r) say(...message.r);
    if (message?.log) out(`      ${message.log}`);
  }
  return run.status === 0;
}

function start() {
  docker('rm', '-f', HELPER, JD);
  execFileSync(join(root, 'docker/jdownloader/run.sh'), [jd, JD, '--add-host', 'files.test:127.0.0.1', '-v', `${data}:/data`]);
  execFileSync('docker', ['run', '-d', '--init', '--name', HELPER, '--network', `container:${JD}`,
    '--user', `${process.getuid()}:${process.getgid()}`, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '-v', `${here}:/agent:ro`, '-v', `${jd}:/jd`, NODE_IMAGE, 'node', '/agent/agent.mjs', 'serve']);
  if (agent('ready')) return true;
  readySeconds = 30;
  const state = docker('inspect', '-f', '{{.State.Running}} {{.State.ExitCode}}', JD).stdout?.trim();
  say('note', 'The container after no answer', `running and exit code: ${state}`);
  return false;
}

function stop() {
  if (docker('inspect', '-f', '{{.State.Running}}', JD).stdout?.trim() !== 'true') {
    say('no', 'The program was still running when it was to exit');
  } else {
    const before = results.length;
    agent('exit');
    const asked = results.slice(before).some(([answer]) => answer === 'yes');
    const ended = asked && spawnSync('docker', ['wait', JD], { timeout: 60_000 }).status === 0;
    say(ended ? 'yes' : 'no', 'It ends by itself after being asked through the API');
    // SIGTERM, so that it still has the chance to save.
    if (!ended) docker('stop', '-t', '60', JD);
  }
  docker('rm', '-f', HELPER, JD);
}

// ---- what is on disk ----

function files(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(folder, e.name)) : e.isFile() ? [join(folder, e.name)] : []);
}

const shown = (path) => relative(jd, path).split('/').map(safeName).join('/');

function listing(title) {
  out(`--- files of cfg/, ${title}`);
  for (const path of files(join(jd, 'cfg')).sort()) {
    out(`      ${shown(path)}  ${statSync(path).size} bytes`);
  }
}

const settingName = (path) => path.replace(/\.json$/, '').split('.').at(-1);

function snapshot() {
  return new Map(files(join(jd, 'cfg')).filter((p) => p.endsWith('.json')).map((p) => [p, readFileSync(p)]));
}

function changes(before, after) {
  for (const [path, bytes] of after) {
    const old = before.get(path);
    if (old && old.equals(bytes)) continue;
    const value = json(bytes);
    const was = old && json(old);
    out(`--- ${old ? 'changed' : 'new'}: ${shown(path)}`);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const differing = Object.fromEntries(
        Object.entries(value).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(was?.[k])));
      for (const line of shape(differing, 'settings')) out(`      ${line}`);
    } else {
      for (const line of shape(value ?? null, 'settings', settingName(path))) out(`      ${line}`);
    }
  }
}

const NUMBERED = /(downloadList|linkcollector)(\d*)\.zip(.*)$/;

function lists(title) {
  const found = files(join(jd, 'cfg')).filter((p) => NUMBERED.test(p));
  for (const kind of ['downloadList', 'linkcollector']) {
    const of = found.filter((p) => NUMBERED.exec(p)[1] === kind)
      .sort((a, b) => Number(NUMBERED.exec(a)[2]) - Number(NUMBERED.exec(b)[2]));
    say(of.length ? 'note' : 'no', `${kind} files, ${title}`, of.map((p) => `${safeName(p.split('/').at(-1))} ${statSync(p).size} bytes`).join(', '));
    const newest = of.at(-1);
    if (!newest) continue;
    try {
      const entries = unzip(readFileSync(newest));
      out(`      entries: ${entries.map((e) => `${safeName(e.name)}(method ${e.method}${e.encrypted ? ', encrypted' : ''})`).join(' ')}`);
      const groups = new Map();
      for (const e of entries) {
        const group = safeName(e.name).replace(/\d+/g, 'N');
        const value = e.data && json(e.data);
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push(value === undefined ? '<not JSON>' : value);
      }
      for (const [group, values] of groups) {
        out(`      entry ${group}, ${values.length} of them:`);
        for (const line of shape(values, 'list')) out(`        ${line}`);
      }
    } catch (error) {
      say('no', `The newest ${kind} can be read, ${title}`, error.message);
    }
  }
}

function versions() {
  for (const name of ['JDownloader.jar', 'Core.jar']) {
    const path = join(jd, name);
    // Printed as it is: the checksum of a public program, not an identifier.
    if (existsSync(path)) console.log(`note  SHA-256 of ${name}: ${createHash('sha256').update(readFileSync(path)).digest('hex')}`);
    say(existsSync(path) ? 'yes' : 'no', `${name} is installed`);
  }
  for (const path of files(join(jd, 'update', 'versioninfo'))) {
    const value = json(readFileSync(path));
    out(`--- ${shown(path)}`);
    if (value === undefined) continue;
    for (const line of shape(value, 'list').slice(0, 12)) out(`      ${line}`);
  }
}

function settingsFiles() {
  const wanted = /GeneralSettings|xtraction|LinkgrabberSettings|GraphicalUserInterface|[Cc]lipboard|[Ff]older[Ww]atch|RemoteAPI|InternetConnection|downloadpath|passwordlist/;
  for (const [path, bytes] of snapshot()) {
    if (!wanted.test(path)) continue;
    const value = json(bytes);
    out(`--- ${shown(path)}`);
    for (const line of shape(value ?? null, 'settings', settingName(path)).slice(0, 80)) out(`      ${line}`);
  }
}

// ---- the run ----

function part(title, work) {
  console.log(`::group::${title}`);
  try {
    work();
  } catch (error) {
    say('no', `${title} runs to its end`, error.message);
    docker('rm', '-f', HELPER, JD);
  }
  console.log('::endgroup::');
}

let first = new Map();

part('Versions', versions);
part('First start', () => {
  if (start()) agent('about');
  stop();
  first = snapshot();
  listing('after the first start');
});
part('Settings', () => {
  if (start()) agent('settings');
  stop();
  changes(first, snapshot());
});
part('Lists', () => {
  if (start()) agent('add');
  stop();
  listing('after links were added and the program exited');
  lists('after a clean exit');
  settingsFiles();
  say(files(join(jd, 'cfg')).some((p) => /account/i.test(p)) ? 'yes' : 'no', 'There are account files', files(join(jd, 'cfg')).filter((p) => /account/i.test(p)).map(shown).join(', '));
});
part('Restart and pause', () => {
  if (start()) agent('again');
  stop();
  lists('after a restart, paused, and a clean exit');
});
part('Killed', () => {
  if (start()) agent('late');
  listing('while running, before the kill');
  docker('kill', '--signal', 'KILL', JD);
  docker('rm', '-f', HELPER, JD);
  listing('after the kill');
  lists('after the kill');
  say(existsSync(join(jd, 'JD2.lock')) ? 'yes' : 'no', 'JD2.lock stays after a kill');
  if (start()) agent('after');
  stop();
});

console.log('\n=== Summary ===');
for (const [answer, question, detail] of results) out(`${answer.padEnd(5)} ${question}${detail ? `: ${detail}` : ''}`);
if (process.env.GITHUB_STEP_SUMMARY) {
  const rows = results.map((r) => `| ${r.map((c) => scrub(c, secrets).replaceAll('|', '/')).join(' | ')} |`);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `| answer | question | detail |\n|---|---|---|\n${rows.join('\n')}\n`);
}
docker('rm', '-f', HELPER, JD);
