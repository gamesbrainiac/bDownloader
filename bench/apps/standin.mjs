// A small program that answers like the part of JDownloader's API that jdownloader.mjs uses, and downloads plainly. It is for
// trying the benchmark itself. Its numbers say nothing about JDownloader, and it never goes on with a part: it starts again.
import { mkdirSync, openSync, closeSync, writeSync, renameSync, readFileSync, writeFileSync, existsSync, ftruncateSync } from 'node:fs';
import { Agent, createServer, get, request } from 'node:http';

const LIST = '/tmp/list.json';
const settings = { LinkgrabberAutostartEnabled: true, MaxSimultaneDownloads: 2, MaxChunksPerFile: 1 };
const state = { grabber: [], downloads: [], collecting: 0, running: false };
if (existsSync(LIST)) Object.assign(state, JSON.parse(readFileSync(LIST, 'utf8')));
const save = () => writeFileSync(LIST, JSON.stringify({ downloads: state.downloads, settings }));
if (state.settings) Object.assign(settings, state.settings);
const agent = new Agent({ keepAlive: true });
let ids = Date.now();

const head = (url) => new Promise((done, failed) => {
  request(url, { method: 'HEAD', agent }, (r) => { r.resume(); done(Number(r.headers['content-length'])); }).on('error', failed).end();
});

const part = (link, file, from, end) => new Promise((done, failed) => {
  get(link.url, { agent, headers: { Range: `bytes=${from}-${end - 1}` } }, (r) => {
    let at = from;
    r.on('data', (data) => { writeSync(file, data, 0, data.length, at); at += data.length; });
    r.on('end', () => (at === end ? done() : failed(new Error('cut'))));
    r.on('error', failed);
  }).on('error', failed);
});

async function download(link) {
  mkdirSync(link.folder, { recursive: true });
  const path = `${link.folder}/${link.url.split('/').pop()}`;
  const file = openSync(`${path}.part`, 'w');
  ftruncateSync(file, link.size);
  const many = link.size > 1_000_000 ? settings.MaxChunksPerFile : 1;
  const step = Math.ceil(link.size / many);
  await Promise.all(Array.from({ length: many }, (_, n) => part(link, file, n * step, Math.min(link.size, (n + 1) * step))));
  closeSync(file);
  renameSync(`${path}.part`, path);
  link.done = true;
}

async function start() {
  const worker = async () => {
    for (;;) {
      const link = state.downloads.flatMap((p) => p.links).find((l) => !l.done && !l.running);
      if (!link) return;
      link.running = true;
      await download(link);
    }
  };
  await Promise.all(Array.from({ length: settings.MaxSimultaneDownloads }, worker));
  save();
}

const calls = {
  '/jd/version': () => 1,
  '/config/list': () => Object.entries(settings).map(([key, value]) => ({ interfaceName: 'made.up.GeneralSettings', storage: null, key, value })),
  '/config/get': (_i, _s, key) => settings[key],
  '/config/set': (_i, _s, key, value) => { settings[key] = value; return true; },
  '/linkgrabberv2/addLinks': async ({ links, destinationFolder }) => {
    state.collecting += 1;
    const pack = { uuid: ids++, links: [] };
    state.grabber.push(pack);
    const urls = links.split('\r\n');
    (async () => {
      const worker = async () => { for (let url = urls.shift(); url; url = urls.shift()) pack.links.push({ url, folder: destinationFolder, size: await head(url) }); };
      await Promise.all(Array.from({ length: 20 }, worker));
      state.collecting -= 1;
    })();
    return { id: pack.uuid };
  },
  '/linkgrabberv2/isCollecting': () => state.collecting > 0,
  '/linkgrabberv2/queryPackages': () => state.grabber.map((p) => ({ uuid: p.uuid, childCount: p.links.length })),
  '/downloadsV2/queryPackages': () => state.downloads.map((p) => ({ uuid: p.uuid, childCount: p.links.length })),
  '/linkgrabberv2/moveToDownloadlist': (_links, packages) => {
    state.downloads.push(...state.grabber.filter((p) => packages.includes(p.uuid)));
    state.grabber = state.grabber.filter((p) => !packages.includes(p.uuid));
    save();
    // Its download controller stays on until it is stopped, and then takes what is moved into its list.
    if (state.running) start();
  },
  '/downloadsV2/queryLinks': () => state.downloads.flatMap((p) => p.links).map((l) => ({
    name: l.url.split('/').pop(), bytesTotal: l.size, finished: !!l.done, running: !!l.running && !l.done,
  })),
  '/downloadcontroller/getCurrentState': () => (state.running ? 'RUNNING' : 'STOPPED_STATE'),
  '/downloadcontroller/start': () => {
    // A start while it is on changes nothing for what is on its way.
    if (!state.running) for (const p of state.downloads) for (const l of p.links) l.running = false;
    state.running = true;
    start();
    return true;
  },
  '/downloadcontroller/stop': () => { state.running = false; return true; },
};

createServer(async (req, res) => {
  const [path, query] = req.url.split('?');
  const call = calls[path];
  const args = query ? query.split('&').map((a) => JSON.parse(decodeURIComponent(a))) : [];
  res.writeHead(call ? 200 : 404, { 'Content-Type': 'application/json', Connection: 'close' });
  res.end(JSON.stringify(call ? { data: (await call(...args)) ?? null } : { type: 'NOT_FOUND' }));
}).listen(3128, '127.0.0.1');
