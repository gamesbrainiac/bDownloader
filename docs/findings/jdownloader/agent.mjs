// Runs in a container that shares JDownloader's network, which has no way out: it serves the
// made-up files that the links point at, and drives the program through its local API.
//   node agent.mjs serve | <step>
// A step prints JSON lines: {"r": [answer, question, detail]} or {"log": line}.
import { createServer } from 'node:http';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { safeKey, safeName, shape } from './shape.mjs';

const API = 'http://127.0.0.1:3128';
const FILES = 'http://files.test:8000/';

const say = (answer, question, detail = '') => console.log(JSON.stringify({ r: [answer, question, detail] }));
const log = (line) => console.log(JSON.stringify({ log: line }));

// ---- the made-up file host ----

function serve() {
  let failing = false;
  createServer((request, response) => {
    const name = request.url.split('?')[0].slice(1);
    if (name === 'control/fail') {
      failing = true;
      return response.end('ok');
    }
    if (!/^[a-z]+\.zip$/.test(name) || (failing && name === 'fail.zip')) {
      response.writeHead(404);
      return response.end();
    }
    const slow = name === 'slow.zip';
    const size = slow ? 20_000_000 : 4096;
    const from = Number(/^bytes=(\d+)-/.exec(request.headers.range ?? '')?.[1] ?? 0);
    const headers = { 'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': size - from };
    if (from) headers['Content-Range'] = `bytes ${from}-${size - 1}/${size}`;
    response.writeHead(from ? 206 : 200, headers);
    if (request.method === 'HEAD') return response.end();
    let left = size - from;
    const chunk = Buffer.alloc(slow ? 5000 : 4096);
    const send = () => {
      if (response.destroyed) return;
      const part = chunk.subarray(0, Math.min(chunk.length, left));
      left -= part.length;
      if (left <= 0) return response.end(part);
      response.write(part);
      setTimeout(send, slow ? 250 : 0);
    };
    send();
  }).listen(8000, '127.0.0.1');
}

// ---- the program's API ----

async function call(path, ...args) {
  const query = args.map((a) => encodeURIComponent(JSON.stringify(a))).join('&');
  const answer = await fetch(`${API}${path}${query ? `?${query}` : ''}`, { signal: AbortSignal.timeout(30_000) });
  const text = await answer.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  if (!answer.ok) {
    const type = /^[A-Z_]{2,40}$/.test(body?.type) ? body.type : 'no type';
    throw new Error(`${path}: HTTP ${answer.status}, ${type}`);
  }
  return body && typeof body === 'object' && 'data' in body ? body.data : body;
}

async function attempt(question, work) {
  try {
    const detail = await work();
    say('yes', question, detail ?? '');
    return true;
  } catch (error) {
    say('no', question, error.message);
    return false;
  }
}

async function ready() {
  const start = Date.now();
  const seconds = Number(process.env.JD_READY_SECONDS ?? 120);
  while (Date.now() - start < seconds * 1000) {
    try {
      await call('/jd/version');
      say('yes', 'The local API answers', `after ${Math.round((Date.now() - start) / 1000)} s`);
      return true;
    } catch {
      await sleep(2000);
    }
  }
  say('no', 'The local API answers', `nothing on port 3128 for ${seconds} s`);
  return false;
}

const until = async (test, seconds) => {
  for (let i = 0; i < seconds; i += 1) {
    if (await test()) return true;
    await sleep(1000);
  }
  return false;
};

// ---- the steps ----

async function about() {
  await attempt('Version of the program', async () => {
    const version = await call('/jd/version');
    return Number.isInteger(version) ? `revision ${version}` : shape(version, 'list').join('; ');
  });
  await attempt('The API lists its methods', async () => {
    const help = await call('/help');
    const text = typeof help === 'string' ? help : JSON.stringify(help);
    const wanted = /\/(linkgrabberv2|downloadsV2|downloadcontroller|config|system|extraction|accountsV2)\/[A-Za-z]+/g;
    const methods = [...new Set(text.match(wanted) ?? [])].sort();
    if (!methods.length) throw new Error('no method names found');
    for (const method of methods) log(`method ${method}`);
    return `${methods.length} methods`;
  });
}

const RELEVANT = /speedlimit|simult|chunks|downloadfolder|fileexists|retr|passwordlist|deletearchive|autoextract|unpack|clipboard|autoconfirm|autostart|folderwatch|clicknload|externinterface|^proxy/i;

async function entries() {
  const query = { pattern: '.*', returnDescription: false, returnValues: true, returnDefaultValues: true, returnEnumInfo: true };
  let list;
  try {
    list = await call('/config/list', query);
  } catch {
    list = await call('/config/list', '.*', false, true, true, true);
  }
  return list.filter((e) => RELEVANT.test(e.key));
}

const first = (value, key) => shape(value ?? null, 'settings', key).join('; ');

async function settings() {
  let list = [];
  await attempt('The settings can be listed', async () => {
    list = await entries();
    for (const e of list) {
      log(`setting ${safeName(e.interfaceName)} | ${safeKey(e.key)} | ${safeName(String(e.abstractType ?? e.type))} | default ${first(e.defaultValue, e.key)}`);
    }
    return `${list.length} entries that may matter`;
  });
  const wanted = {
    defaultdownloadfolder: '/data/dl/default',
    downloadspeedlimit: 2048000,
    downloadspeedlimitenabled: true,
    maxsimultanedownloads: 5,
    maxsimultanedownloadsperhost: 2,
    maxsimultanedownloadsperhostenabled: true,
    maxchunksperfile: 3,
    maxpluginretries: 7,
    passwordlist: ['made-up-pass-1', 'made-up-pass-2'],
    iffileexistsaction: 'SKIP_FILE',
    deletearchivefilesafterextractionaction: 'NULL',
  };
  for (const [name, value] of Object.entries(wanted)) {
    const e = list.find((entry) => entry.key.toLowerCase() === name);
    if (!e) {
      say('no', `Setting ${name} is found`, 'no key of that name');
      continue;
    }
    await attempt(`Setting ${name} can be changed`, async () => {
      const at = [e.interfaceName, e.storage ?? 'null', e.key];
      await call('/config/set', ...at, value);
      const now = await call('/config/get', ...at);
      return `asked ${first(value, e.key)}; now ${first(now, e.key)}`;
    });
  }
}

async function grabbed() {
  return call('/linkgrabberv2/queryPackages', { childCount: true, saveTo: true, comment: true, enabled: true });
}

async function links(state) {
  return call(`/${state}/queryLinks`, {
    bytesLoaded: true, bytesTotal: true, enabled: true, finished: true, running: true, status: true,
    priority: true, comment: true, url: true, availability: true, extractionStatus: true,
  });
}

async function show(state) {
  await attempt(`Links of ${state} can be read`, async () => {
    const list = await links(state);
    for (const link of list) {
      const own = safeName(String(link.name));
      const { name, url, ...rest } = link;
      log(`${state} ${own}: ${shape(rest, 'list').slice(1).join('; ')}`);
    }
    return `${list.length} links`;
  });
}

async function add() {
  const job = [{ text: `${FILES}job.zip`, packageName: 'Made Up Job', comment: 'a made-up comment', enabled: 'TRUE', autoStart: 'FALSE' }];
  mkdirSync('/jd/folderwatch', { recursive: true });
  writeFileSync('/jd/folderwatch/made.crawljob', JSON.stringify(job));
  const batches = {
    'Made Up One': { links: ['ok.zip', 'slow.zip', 'fail.zip'], extractPassword: 'made-up-pass-1', destinationFolder: '/data/dl/default' },
    'Made Up Two': { links: ['off.zip', 'later.zip'], destinationFolder: '/data/dl/custom', priority: 'HIGH' },
    'Made Up Grabber': { links: ['grab.zip'], destinationFolder: '/data/dl/default' },
  };
  for (const [packageName, batch] of Object.entries(batches)) {
    await attempt(`Links of ${packageName} can be added`, () =>
      call('/linkgrabberv2/addLinks', { ...batch, links: batch.links.map((l) => FILES + l).join('\r\n'), packageName, autostart: false }).then(() => ''));
  }
  await attempt('The link grabber holds the packages', async () => {
    let names = [];
    await until(async () => {
      names = (await grabbed()).map((p) => p.name);
      return ['Made Up One', 'Made Up Two', 'Made Up Grabber'].every((n) => names.includes(n));
    }, 60);
    await sleep(15_000);
    names = (await grabbed()).map((p) => p.name);
    return names.map((n) => (/^Made Up [A-Za-z]+$/.test(n) ? n : '<other>')).join(', ');
  });
  say(existsSync('/jd/folderwatch/made.crawljob') ? 'no' : 'yes', 'A .crawljob file in folderwatch is taken');

  const packages = await grabbed();
  const moved = packages.filter((p) => ['Made Up One', 'Made Up Two'].includes(p.name)).map((p) => p.uuid);
  await attempt('Two packages move to the download list', () => call('/linkgrabberv2/moveToDownloadlist', [], moved).then(() => ''));
  await sleep(5000);
  const list = await links('downloadsV2');
  const named = (name) => list.filter((l) => l.name === name).map((l) => l.uuid);
  await attempt('A link can be disabled', () => call('/downloadsV2/setEnabled', false, named('off.zip'), []).then(() => ''));
  await attempt('A link can be given a comment', () =>
    call('/downloadsV2/setComment', named('later.zip'), [], false, 'a made-up comment').then(() => ''));
  await fetch(`${FILES}control/fail`);
  await attempt('Downloads start', () => call('/downloadcontroller/start').then(() => ''));
  await sleep(25_000);
  await show('downloadsV2');
  await show('linkgrabberv2');
}

async function again() {
  await show('downloadsV2');
  await show('linkgrabberv2');
  await attempt('Downloads start again', () => call('/downloadcontroller/start').then(() => ''));
  await sleep(10_000);
  await attempt('Downloads can be paused', () => call('/downloadcontroller/pause', true).then(() => ''));
  await sleep(3000);
  await show('downloadsV2');
}

async function late() {
  await attempt('A link is added just before the kill', async () => {
    await call('/linkgrabberv2/addLinks', { links: `${FILES}late.zip`, packageName: 'Made Up Late', autostart: false });
    const there = await until(async () => (await grabbed()).some((p) => p.name === 'Made Up Late'), 30);
    if (!there) throw new Error('it did not appear');
    await call('/downloadcontroller/start');
    await sleep(8000);
  });
}

async function after() {
  await attempt('After the kill, the link added just before it is there', async () => {
    await sleep(10_000);
    if (!(await grabbed()).some((p) => p.name === 'Made Up Late')) throw new Error('it is gone');
  });
  await show('downloadsV2');
}

async function exit() {
  await attempt('The program accepts to exit', () => call('/system/exitJD').then(() => ''));
}

const STEPS = { ready, about, settings, add, again, late, after, exit };
const step = process.argv[2];
if (step === 'serve') {
  serve();
} else if (step === 'ready') {
  process.exitCode = (await ready()) ? 0 : 1;
} else {
  await STEPS[step]().catch((error) => say('no', `Step ${step} runs to its end`, error.message));
}
