// Only starts JDownloader with its window, in every way of apps/jd-window.mjs at once, and prints what each does after
// 20, 60 and 120 s: its processes, ports, windows, what it printed, and a small picture of the screen. Nothing is
// measured. Started by `./run --only-start`.
//
//   node start.mjs --jd FOLDER|standin --image DESKTOP --out FOLDER --work FOLDER
//
// Exit: 0 one of the ways that can be measured works, 1 none does.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { hostname, userInfo } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Desktop } from './apps/desktop.mjs';
import { WAYS, api, firstStarted, running, windowRun } from './apps/jd-window.mjs';
import { LIMITS, SCREEN } from './cases.mjs';
import { redact } from './redact.mjs';
import { container, docker, now, remove, run, sleep } from './tools.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { values: options } = parseArgs({ options: { jd: { type: 'string' }, image: { type: 'string' }, out: { type: 'string' }, work: { type: 'string' } } });
const out = resolve(options.out);
const work = resolve(options.work);
const standin = options.jd === 'standin';
const AT = [20, 60, 120];
const name = `bd-start-${process.pid}`;
const pictures = join(out, 'pictures');
mkdirSync(pictures, { recursive: true });

const own = [hostname(), userInfo().username === 'root' ? '' : userInfo().username];
const clean = (text) => redact(text, own);

/** The sockets that wait for connections in the container. */
async function listening(app) {
  const said = await docker('exec', app, 'sh', '-c', 'cat /proc/net/tcp /proc/net/tcp6 2>/dev/null; true').catch(() => '');
  const ports = said.split('\n').map((line) => line.trim().split(/\s+/)).filter((f) => f[3] === '0A').map((f) => {
    const [address, port] = f[1].split(':');
    const where = /^0+$/.test(address) ? 'all' : /^(0100007F|0{16}FFFF00000100007F|0{24}01000000)$/.test(address) ? 'loopback' : 'one address';
    return `${parseInt(port, 16)} (${where})`;
  });
  return [...new Set(ports)].join(', ') || 'nothing';
}

async function windows(display) {
  const ids = (await display.run('xdotool', 'search', '--name', '').catch(() => '')).split('\n').filter(Boolean);
  const found = [];
  for (const id of ids) {
    const [width, height] = await display.size(id).catch(() => [0, 0]);
    const title = await display.run('xdotool', 'getwindowname', id).catch(() => '');
    // Without the screen itself, and the helpers that a toolkit makes without a name.
    if (width > 20 && height > 20 && (title || (width >= 100 && `${width}x${height}` !== SCREEN))) found.push({ title, width, height, shown: false, id });
  }
  const shown = new Set((await display.run('xdotool', 'search', '--onlyvisible', '--name', '').catch(() => '')).split('\n'));
  return found.map((w) => ({ ...w, shown: shown.has(w.id) }));
}

/** The end of the newest files that it writes about itself. */
function logs(folder) {
  const below = join(folder, 'logs');
  const files = existsSync(below) ? readdirSync(below, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name)).map((path) => ({ path, ...statSync(path) })).filter((f) => f.size > 0)
    .sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 4) : [];
  return files.map((f) => ({ name: f.path.slice(below.length + 1), lines: readFileSync(f.path).subarray(-20_000).toString().split('\n') }))
    .filter((f) => !f.lines.join('').includes('\0'));
}

async function picture(display, way) {
  await display.run('import', '-window', 'root', '-resize', '480', '-colors', '64', `PNG8:/pictures/${way}.png`).catch(() => {});
  const file = join(pictures, `${way}.png`);
  if (!existsSync(file)) return [`no picture`];
  return [`=== picture ${way} begin`, ...readFileSync(file).toString('base64').match(/.{1,100}/g), `=== picture ${way} end`];
}

/** One way: started, looked at, removed. Its lines are printed together, so that the ways do not mix. */
async function look(way) {
  const app = `${name}-${way}`;
  const folder = join(work, way, 'jd');
  const display = new Desktop(`${app}-display`, { image: options.image, work: join(work, way), pictures });
  const limits = ['--cpuset-cpus', '0-3', '--memory', LIMITS.memory, '--memory-swap', LIMITS.memory];
  let works = false;
  const say = (lines) => console.log(lines.map((line) => `[${way}] ${line}`).join('\n'));
  try {
    mkdirSync(folder, { recursive: true });
    if (!standin) {
      // What the first start shows is seen before it is stopped: a question there would explain the rest.
      const seenFirst = async () => say([...(await windows(display)).map((w) => `first start, window: ${clean(w.title) || '(no name)'} ${w.width}x${w.height}`),
        ...await picture(display, 'before-stop')]);
      const from = WAYS[way].firstStart ? await firstStarted({ folder: resolve(options.jd), into: join(work, way, 'first'), name: `${app}-first`,
        display, image: options.image, more: limits, before: seenFirst }) : resolve(options.jd);
      execFileSync('cp', ['-a', `${from}/.`, folder]);
    }
    await display.open();
    await docker('network', 'create', '--internal', app);
    const args = windowRun(way, { network: app, work: folder, display, image: options.image, more: limits });
    if (standin) args.splice(-3, 3, 'node', '/bench/standin.mjs');
    if (standin) args.splice(0, 0, '-v', `${join(here, 'apps')}:/bench:ro`);
    const started = now();
    await container(app, args);
    for (const [step, at] of AT.entries()) {
      await sleep(Math.max(0, started + at * 1000 - now()));
      const alive = await running(app);
      const answer = alive ? await api(app) : 'no process';
      const shown = await windows(display);
      works = answer === '200' && shown.some((w) => w.shown && w.title.startsWith('JDownloader') && w.width >= 400);
      const last = !alive || works || step === AT.length - 1;
      const lines = [`after ${at} s: ${alive ? 'runs' : `ended, ${await docker('inspect', '-f', 'exit {{.State.ExitCode}}, out of memory {{.State.OOMKilled}}', app).catch(() => 'gone')}`}`,
        `API: ${answer}`, ...(alive ? [`listens: ${await listening(app)}`] : []),
        ...(alive ? (await docker('top', app, '-eo', 'pid,ppid,etimes,args').catch(() => '')).split('\n').map((l) => `process: ${clean(l)}`) : []),
        ...shown.map((w) => `window: ${clean(w.title) || '(no name)'} ${w.width}x${w.height}${w.shown ? '' : ' (not shown)'}`),
        ...(shown.length ? [] : ['window: none'])];
      const console_ = existsSync(join(folder, 'console.txt')) ? readFileSync(join(folder, 'console.txt'), 'utf8').split('\n').filter(Boolean) : [];
      lines.push(`printed, ${console_.length} lines, the last:`, ...console_.slice(last ? -40 : -8).map((l) => `  ${clean(l)}`));
      // What the shell or Java printed before it could write to that file.
      const own_ = await run('docker', ['logs', '--tail', '20', app]).then((said) => `${said.stdout}${said.stderr}`, () => '');
      lines.push(...own_.split('\n').filter(Boolean).map((l) => `container: ${clean(l)}`));
      if (last) {
        for (const log of logs(folder)) lines.push(`its log ${clean(log.name)}:`, ...log.lines.filter(Boolean).slice(-15).map((l) => `  ${clean(l)}`));
        lines.push(...await picture(display, way));
      }
      say(lines);
      if (works) await settings(app, say);
      if (last) break;
    }
  } catch (error) {
    say([`could not be tried: ${clean(error.message)}`]);
  } finally {
    await remove(app);
    await display.close();
    await docker('network', 'rm', app).catch(() => {});
  }
  return works;
}

/** Which of its settings sound like a question at the first start, or like its window: names, and yes or no. */
async function settings(app, say) {
  const script = "const q=encodeURIComponent(JSON.stringify({pattern:'.*',returnDescription:false,returnValues:true,returnDefaultValues:true,returnEnumInfo:true}));" +
    "fetch('http://127.0.0.1:3128/config/list?'+q).then(r=>r.json()).then(b=>{for(const e of (b.data??b)){" +
    "if(/welcome|first|dialog|eula|license|silent|tray|language|startup|setup|wizard/i.test(e.key))" +
    "console.log(e.interfaceName+' | '+e.key+' | '+(typeof e.value==='boolean'?e.value:typeof e.value))}}).catch(e=>console.log('not listed: '+e.message))";
  const said = await docker('exec', app, 'node', '-e', script).catch((error) => error.message);
  say(said.split('\n').slice(0, 60).map((l) => `setting: ${clean(l)}`));
}

const ways = Object.keys(WAYS);
const worked = await Promise.all(ways.map(look));
const summary = ['# JDownloader with its window: only its start', '', ...ways.map((way, n) => `- ${way}: ${worked[n] ? 'works' : 'does not work'}`), ''];
appendFileSync(join(out, 'report.md'), summary.join('\n'));
console.log(summary.join('\n'));
writeFileSync(join(out, 'results.jsonl'), '');
process.exitCode = ways.some((way, n) => worked[n] && way !== 'no-window') ? 0 : 1;
