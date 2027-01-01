// Runs in a container that shares JDownloader's network, which has no way out: it serves the
// made-up files that the links point at, and drives the program through its local API.
//   node agent.mjs serve | <step>
// The second run: only what the first one (run of 1 January 2027) left open.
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
  createServer((request, response) => {
    const name = request.url.split('?')[0].slice(1);
    // broken.zip is there when asked about, and gone when fetched. offline.zip is never there.
    if (!/^[a-z]+\.zip$/.test(name) || name === 'offline.zip' || (name === 'broken.zip' && request.method !== 'HEAD')) {
      response.writeHead(404);
      return response.end();
    }
    const size = name === 'fast.zip' ? 50_000_000 : 4096;
    const from = Number(/^bytes=(\d+)-/.exec(request.headers.range ?? '')?.[1] ?? 0);
    const headers = { 'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': size - from };
    if (from) headers['Content-Range'] = `bytes ${from}-${size - 1}/${size}`;
    response.writeHead(from ? 206 : 200, headers);
    if (request.method === 'HEAD') return response.end();
    let left = size - from;
    const chunk = Buffer.alloc(65536);
    const send = () => {
      while (left > 0 && !response.destroyed) {
        const part = chunk.subarray(0, Math.min(chunk.length, left));
        left -= part.length;
        if (!response.write(part) && left > 0) return response.once('drain', send);
      }
      if (!response.destroyed) response.end();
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

const PARTS = ['extraction', 'folderwatch'];

async function extensions() {
  await attempt('The API lists its methods', async () => {
    const help = await call('/help');
    const text = typeof help === 'string' ? help : JSON.stringify(help);
    const methods = [...new Set(text.match(/\/(extensions|downloadsV2|extraction|config)\/[A-Za-z]+/g) ?? [])].sort();
    for (const method of methods) log(`method ${method}`);
    return `${methods.length} methods`;
  });
  const list = () => call('/extensions/list', { installed: true, enabled: true, name: true, configInterface: true });
  const describe = (e) => `${safeName(String(e.id))}: installed ${e.installed === true}, enabled ${e.enabled === true}, ${safeName(String(e.configInterface))}`;
  await attempt('The extensions can be listed', async () => {
    const all = await list();
    for (const e of all) log(`extension ${describe(e)}`);
    return `${all.length} extensions`;
  });
  for (const id of PARTS) {
    await attempt(`Extension ${id} can be installed`, async () => {
      const find = async () => (await list()).find((e) => String(e.id).toLowerCase() === id);
      const e = await find();
      if (!e) throw new Error('not in the list');
      if (e.installed !== true) {
        await call('/extensions/install', e.id);
        if (!(await until(async () => (await find())?.installed === true, 90))) throw new Error('not installed after 90 s');
        return 'installed now';
      }
      return 'was installed already';
    });
  }
}

const config = async () => {
  const query = { pattern: '.*', returnDescription: false, returnValues: true, returnDefaultValues: true, returnEnumInfo: true };
  try {
    return await call('/config/list', query);
  } catch {
    return call('/config/list', '.*', false, true, true, true);
  }
};

const first = (value, key) => shape(value ?? null, 'settings', key).join('; ');

async function enumValues(e) {
  const values = await call('/config/listEnum', e.type);
  return values.map((v) => safeName(String(v?.name ?? v))).join(', ');
}

async function extensionSettings() {
  let list = [];
  await attempt('The settings can be listed', async () => {
    list = await config();
    return `${list.length} entries`;
  });
  const shown = list.filter((e) => /xtraction|folderwatch/i.test(e.interfaceName) ||
    /^(IfFileExistsAction|OnSkipDueToAlreadyExistsAction|MaxDownloadsPerHostEnabled|CleanupAfterDownloadAction)$/i.test(e.key));
  for (const e of shown) {
    log(`setting ${safeName(e.interfaceName)} | ${safeKey(e.key)} | ${safeName(String(e.abstractType ?? e.type))} | default ${first(e.defaultValue, e.key)}`);
    if (String(e.abstractType).startsWith('ENUM')) {
      await attempt(`Values of ${safeKey(e.key)}`, () => enumValues(e));
    }
  }
  const find = (pattern) => shown.find((e) => pattern.test(e.key) && /xtraction/i.test(e.interfaceName));
  const set = async (question, e, value) => {
    if (!e) return say('no', question, 'no such setting');
    await attempt(question, async () => {
      const at = [e.interfaceName, e.storage ?? 'null', e.key];
      await call('/config/set', ...at, typeof value === 'function' ? await value(e) : value);
      return `${safeKey(e.key)} now ${first(await call('/config/get', ...at), e.key)}`;
    });
  };
  await set('The password list can be set', find(/passwordlist/i), ['made-up-pass-1', 'made-up-pass-3']);
  await set('Deleting archives can be set', find(/delete.*archive/i), async (e) =>
    (await enumValues(e)).split(', ').find((v) => v !== 'NULL' && !/NOTHING|KEEP/.test(v)));
  await set('The unpack folder can be switched on', find(/custom.*path.*enabled|custom.*folder.*enabled/i), true);
  await set('The unpack folder can be set', find(/^customextractionpath$|unpackpath|extractionpath$/i), '/data/dl/unpacked');
}

async function folderwatch() {
  mkdirSync('/jd/folderwatch', { recursive: true });
  const job = [{ text: `${FILES}job.zip`, packageName: 'Made Up Job', autoStart: 'FALSE' }];
  writeFileSync('/jd/folderwatch/made.crawljob', JSON.stringify(job));
  const taken = await until(async () => !existsSync('/jd/folderwatch/made.crawljob'), 45);
  say(taken ? 'yes' : 'no', 'A .crawljob file is taken within 45 s with Folder Watch installed');
}

const setting = async (key, value) => {
  const e = (await config()).find((entry) => entry.key.toLowerCase() === key);
  if (!e) throw new Error(`no setting ${key}`);
  await call('/config/set', e.interfaceName, e.storage ?? 'null', e.key, value);
};

const packagesOf = (state) => call(`/${state}/queryPackages`, { childCount: true });
const linksOf = (state) => call(`/${state}/queryLinks`, { bytesLoaded: true, enabled: true, finished: true, running: true, status: true });

async function states() {
  await attempt('One download at once, 200000 as the speed limit, and no automatic start', async () => {
    await setting('linkgrabberautostartenabled', false);
    await setting('maxsimultanedownloads', 1);
    await setting('downloadspeedlimit', 200000);
    await setting('downloadspeedlimitenabled', true);
  });
  const batches = [
    ['Made Up One', { links: ['broken.zip', 'offline.zip', 'fast.zip', 'queued.zip', 'disabled.zip'], destinationFolder: '/data/dl/default' }],
    ['Made Up Two', { links: ['secret.zip'], extractPassword: 'made-up-pass-2', downloadPassword: 'made-up-pass-3' }],
    ['Made Up Three', { links: ['plain.zip'] }],
  ];
  for (const [packageName, batch] of batches) {
    await attempt(`Links of ${packageName} can be added`, () =>
      call('/linkgrabberv2/addLinks', { ...batch, links: batch.links.map((l) => FILES + l).join('\r\n'), packageName, autostart: false }).then(() => ''));
  }
  await sleep(20_000);
  const packages = await packagesOf('linkgrabberv2');
  const moved = packages.filter((p) => ['Made Up One', 'Made Up Two'].includes(p.name)).map((p) => p.uuid);
  await attempt('Two packages move to the download list', () => call('/linkgrabberv2/moveToDownloadlist', [], moved).then(() => ''));
  await sleep(5000);
  const list = await linksOf('downloadsV2');
  const named = (name) => list.filter((l) => l.name === name).map((l) => l.uuid);
  await attempt('A link can be disabled before it starts', () => call('/downloadsV2/setEnabled', false, named('disabled.zip'), []).then(() => ''));
  const two = (await packagesOf('downloadsV2')).filter((p) => p.name === 'Made Up Two').map((p) => p.uuid);
  await attempt('A package can be given a comment', () => call('/downloadsV2/setComment', [], two, false, 'a made-up comment').then(() => ''));
  await attempt('A package can be given a priority', () => call('/downloadsV2/setPriority', 'HIGHEST', [], two).then(() => ''));
  await attempt('Downloads start', () => call('/downloadcontroller/start').then(() => ''));
  await sleep(30_000);
  await attempt('Bytes per second of fast.zip with the limit at 200000', async () => {
    const bytes = async () => (await linksOf('downloadsV2')).find((l) => l.name === 'fast.zip')?.bytesLoaded ?? 0;
    const before = await bytes();
    await sleep(20_000);
    const after = await bytes();
    if (!before || after >= 50_000_000) throw new Error(`not measured: ${before} then ${after}`);
    return String(Math.round((after - before) / 20));
  });
  await attempt('Downloads stop', () => call('/downloadcontroller/stop').then(() => ''));
  await sleep(3000);
  for (const link of await linksOf('downloadsV2')) {
    const { name, ...rest } = link;
    log(`downloadsV2 ${safeName(String(name))}: ${shape(rest, 'list').slice(1).join('; ')}`);
  }
}

async function exit() {
  await attempt('The program accepts to exit', () => call('/system/exitJD').then(() => ''));
}

const STEPS = { ready, extensions, extensionSettings, folderwatch, states, exit };
const step = process.argv[2];
if (step === 'serve') {
  serve();
} else if (step === 'ready') {
  process.exitCode = (await ready()) ? 0 : 1;
} else {
  await STEPS[step]().catch((error) => say('no', `Step ${step} runs to its end`, error.message));
}
