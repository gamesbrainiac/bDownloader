// bDownloader's side: the app of apps/bdownloader, a release build without test plugins, with its window, as a new
// installation has it. Links are handed over with its command line, which is to it what the API is to JDownloader. What
// the command line cannot do, a user's click in the window does: see CLICKS.
//
// An adapter is a class with what bench.mjs calls:
//   open()            starts the app. Until then it cannot take a download. `started` is when its container was started,
//                     `readyAt` when it had its window and took commands, and `window` says how large that is
//   give(links)       hands over links [{ url, folder }], ready to start
//   go()              lets them start
//   kill(), resume()  ends the app at once; starts it again, without telling it to go on. If it does not, bench.mjs
//                     calls press()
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

/** Where to click in the window, as it opens (900 x 600): see docker/app/hands.sh. */
const CLICKS = { grabber: [160, 22], startAll: [140, 67], downloads: [60, 22] };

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
    this.handle = window;
    this.window = (await this.display.size(window)).join('x');
  }

  command(...args) { return docker('exec', this.name, '/app/bdownloader', ...args); }
  click(place) { return this.display.click(this.handle, ...CLICKS[place]); }
  async grabbed() { return Number(/link grabber: (\d+)/.exec(await this.command('status'))[1]); }

  /** Into its link grabber, which looks at each link: ready once the server has been asked about all. */
  async collect(links) {
    // What `go` still does after its click must not press "Start all" for these links.
    await this.after;
    const asked = await this.requests();
    // A command line has a limit.
    for (let at = 0; at < links.length; at += 200) await this.command('add', ...links.slice(at, at + 200).map((link) => link.url));
    await until(`bDownloader has the ${links.length} links`, 600, async () => (await this.grabbed()) === links.length, 100);
    await until('bDownloader has looked at every link', 600, async () => (await this.requests()) >= asked + links.length, 100);
    await sleep(500);
  }

  async give(links) {
    await this.collect(links);
    await this.click('grabber');
  }

  /** "Start all", which the command line does not have: `bdownloader start` starts only what is in the download list. */
  async go() {
    await this.click('startAll');
    // A user looks at the downloads then. A click that a busy window missed is made once more.
    this.after = (async () => {
      await sleep(300);
      await this.click('downloads');
      await sleep(3000);
      if (readdirSync(this.folder_).length || !(await this.grabbed())) return;
      await this.click('grabber');
      await sleep(300);
      await this.click('startAll');
    })().catch(() => {});
  }

  /** What a user does who has to tell it to go on. */
  press() { return this.command('start'); }

  kill() { return docker('kill', this.name); }

  async resume() {
    await docker('start', this.name);
    await this.ready();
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
    await this.after;
    await remove(this.name);
    await this.display.close();
  }
}
