// bDownloader's side: the app of apps/bdownloader, a release build without test plugins, with its window, as a new
// installation has it. Links are handed over with its command line, which is to it what the API is to JDownloader.
//
// An adapter is a class with what bench.mjs calls:
//   open()            starts the app. Until then it cannot take a download. `started` is when its container was started,
//                     `readyAt` when it had its window and took commands, and `window` says how large that is
//   collect(links)    hands over links [{ url, folder }]: the program looks at each
//   queue()           makes them ready to start, and starts nothing. May give what state its downloading was in
//   go()              lets them start
//   kill(), resume()  ends the app at once; starts it again, without telling it to go on. If it does not, bench.mjs
//                     calls press()
//   saved(when)       after a kill: { links, bytes } that it has saved of its list. Asked when it is 'killed', and once
//                     it is 'restarted'; it answers one of the two
//   state()           what the app says about its downloads, for a run that failed: numbers, names we gave, short words
//   idle(links)       the app is open, has these links, and runs none
//   still(links)      fails unless it is open with that many links, after it was measured doing nothing
//   saves(folder)     where on this machine the files of `folder` land
//   clear(folder)     removes them
//   picture(file)     keeps a picture of the screen
//   close()           ends it and removes its containers
// `name` is the container to measure, `display.name` the one of its screen if it has one, and `warm` says whether one
// process can do several runs.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { container, docker, now, remove, sleep, until } from '../tools.mjs';
import { Desktop } from './desktop.mjs';

export class BDownloader {
  static warm = true;

  constructor(options) {
    Object.assign(this, options);
    this.home = join(this.work, 'home');
    this.folder_ = join(this.downloads, 'bdownloader');
    this.display = new Desktop(`${this.name}-display`, options);
  }

  args() {
    return ['--network', this.network, '--cpuset-cpus', this.limits.cpus, '--memory', this.limits.memory, '--memory-swap', this.limits.memory,
      '--user', `${process.getuid()}:${process.getgid()}`, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
      ...this.display.args(), '-e', 'HOME=/tmp/home', '-e', 'XDG_RUNTIME_DIR=/tmp/run', '--tmpfs', '/tmp/run:mode=1777',
      '-v', `${this.program}:/app/bdownloader:ro`, '-v', '/etc/ssl/certs/ca-certificates.crt:/etc/ssl/certs/ca-certificates.crt:ro',
      '-v', `${this.home}:/tmp/home`, '-v', `${this.folder_}:/tmp/home/Downloads`, this.image];
  }

  async open() {
    try {
      await this.start();
    } catch (error) {
      error.notUp = true;
      throw error;
    }
  }

  async start() {
    const same = this.settings;
    // The command line has no way to set them. They are the app's first settings, so nothing has to.
    if (same && (same.atOnce !== 3 || same.perFile !== 4)) throw new Error('bDownloader cannot be given other settings by its command line');
    await this.close();
    rmSync(this.work, { recursive: true, force: true });
    mkdirSync(join(this.home, 'Downloads'), { recursive: true });
    mkdirSync(this.folder_, { recursive: true });
    this.clear();
    await this.display.open();
    this.started = now();
    await container(this.name, ['--init', ...this.args(), 'sh', '-c', 'exec /app/bdownloader >>/tmp/home/app.log 2>&1']);
    await this.ready();
  }

  async ready() {
    let window;
    await until('bDownloader shows its window and answers commands', 60, async () =>
      (window = await this.display.window('^bDownloader$')) && await this.command('status').then(() => true, () => false), 100);
    this.readyAt = now();
    this.window = (await this.display.size(window)).join('x');
  }

  command(...args) { return docker('exec', this.name, '/app/bdownloader', ...args); }
  async grabbed() { return Number(/link grabber: (\d+)/.exec(await this.command('status'))[1]); }

  /** Into its link grabber, which looks at each link: ready once the server has been asked about all. */
  async collect(links) {
    const asked = await this.requests();
    // A command line has a limit.
    for (let at = 0; at < links.length; at += 200) await this.command('add', ...links.slice(at, at + 200).map((link) => link.url));
    await until(`bDownloader has the ${links.length} links`, 600, async () => (await this.grabbed()) === links.length, 100);
    await until('bDownloader has looked at every link', 600, async () => (await this.requests()) >= asked + links.length, 100);
    await sleep(500);
  }

  /** What waits in its link grabber goes into the download list with `go`, so there is nothing to do before. */
  async queue() {}

  /** As "Start all" in its window: what waits in the link grabber, and the download list. */
  go() { return this.command('start'); }
  press() { return this.go(); }

  kill() { return docker('kill', this.name); }

  async resume() {
    await docker('start', this.name);
    await this.ready();
  }

  async saved(when) {
    if (when !== 'killed') return undefined;
    const all = JSON.parse(readFileSync(join(this.home, '.local', 'share', 'bdownloader', 'downloads.json'), 'utf8'));
    const find = (value) => Array.isArray(value?.downloads) ? value.downloads :
      value && typeof value === 'object' ? Object.values(value).map(find).find(Boolean) : undefined;
    const downloads = find(all);
    const ranges = downloads.flatMap((d) => d.progress?.ranges ?? []);
    return { links: downloads.length, bytes: ranges.reduce((sum, r) => sum + r.end - r.start, 0) };
  }

  async state() {
    const said = (work) => work().catch((error) => String(error.stderr || error.message).slice(0, 200));
    let log = '';
    try { log = readFileSync(join(this.home, 'app.log'), 'utf8'); } catch { /* it never started */ }
    return {
      container: await said(() => docker('inspect', '-f', '{{.State.Status}}', this.name)),
      status: await said(async () => (await this.command('status')).replaceAll('\n', ' / ')),
      links: await said(async () => JSON.parse(await this.command('list', '--json')).downloads.slice(0, 5)),
      log: log.split('\n').slice(-6).join(' / ').slice(0, 400),
    };
  }

  async idle(links) {
    await this.open();
    if (links.length) await this.collect(links);
  }

  async still(links) {
    const found = await this.grabbed();
    if (found !== links) throw new Error(`bDownloader has ${found} of ${links} links`);
  }

  saves() { return this.folder_; }
  /** What is in it, and not the folder itself, which the container has. */
  clear() {
    for (const name of readdirSync(this.folder_)) rmSync(join(this.folder_, name), { recursive: true, force: true });
  }

  picture(file) { return this.display.picture(file); }

  async close() {
    await remove(this.name);
    await this.display.close();
  }
}
