// JDownloader's side: the unmodified program, installed by docker/jdownloader/install.sh and driven through its local API,
// with its window in the same desktop as bDownloader, or without one. bdownloader.mjs says what an adapter has. With `folder: 'standin'`, a small program of ours (standin.mjs) takes its place,
// to try the benchmark where JDownloader cannot be installed.
//
// The log is public: of the program's answers, only numbers and names that we gave are printed.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OTHER_CPUS } from '../cases.mjs';
import { addressOf, ask, container, docker, now, remove, run, until } from '../tools.mjs';
import { redact } from '../redact.mjs';
import { waitsAt } from '../windows.mjs';
import { Desktop } from './desktop.mjs';
import { WAY, WAYS, firstStarted, running, windowRun } from './jd-window.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const NODE = 'node@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e';
const LINKS = { maxsimultanedownloads: 'atOnce', maxchunksperfile: 'perFile' };

export class JDownloader {
  static warm = true;

  constructor(options) {
    Object.assign(this, options);
    this.door = `${this.name}-door`;
    if (this.headful) this.display = new Desktop(`${this.name}-display`, options);
  }

  saves(folder) { return join(this.downloads, folder); }
  clear(folder) { rmSync(this.saves(folder), { recursive: true, force: true }); }
  picture(file) { return this.display?.picture(file); }

  async call(path, ...args) {
    const query = args.map((a) => encodeURIComponent(JSON.stringify(a))).join('&');
    const { status, body } = await ask(`http://${this.address}:3129${path}${query ? `?${query}` : ''}`, { Host: '127.0.0.1:3128' });
    if (status !== 200) throw new Error(`JDownloader answers ${path} with ${status}`);
    try {
      const value = JSON.parse(body);
      return value && typeof value === 'object' && 'data' in value ? value.data : value;
    } catch {
      return body;
    }
  }

  async open() {
    try {
      await this.start();
    } catch (error) {
      error.notUp = true;
      throw error;
    }
  }

  /** A new copy of the installed folder, so that nothing is left of an earlier run. */
  async start() {
    await this.close();
    rmSync(this.work, { recursive: true, force: true });
    mkdirSync(this.work, { recursive: true });
    const args = ['--cpuset-cpus', this.limits.cpus, '--memory', this.limits.memory, '--memory-swap', this.limits.memory, '-v', `${this.downloads}:/data`];
    const own = ['--init', '--network', this.network, '--user', `${process.getuid()}:${process.getgid()}`];
    let installed = this.folder;
    if (this.headful && this.folder !== 'standin' && WAYS[WAY].firstStart) {
      installed = await firstStarted({ folder: this.folder, into: join(dirname(this.work), 'jd-first-started'), name: `${this.name}-first`,
        display: this.display, image: this.image, more: args });
    }
    await this.display?.open();
    if (this.folder !== 'standin') execFileSync('cp', ['-a', `${installed}/.`, this.work]);
    this.started = now();
    if (this.folder === 'standin') {
      await container(this.name, [...own, ...args, '-v', `${here}:/bench:ro`, ...(this.headful ? [...this.display.args(), this.image] : [NODE]),
        'node', '/bench/standin.mjs']);
    } else if (this.headful) {
      await container(this.name, windowRun(WAY, { network: this.network, work: this.work, display: this.display, image: this.image, more: args }));
    } else {
      // Java's own choice of its heap in place of the 600 MB that docker/jdownloader sets: an app's user has no such limit.
      await remove(this.name);
      await run(join(here, '..', '..', 'docker', 'jdownloader', 'run.sh'),
        [this.work, this.name, ...args, '-e', 'JAVA_TOOL_OPTIONS=-Djava.awt.headless=true'],
        { env: { ...process.env, JD_NETWORK: this.network } });
    }
    await this.ready();
    await this.configure();
  }

  /** The stand-in has no window. */
  async shown() {
    let window;
    if (this.headful && this.folder !== 'standin') {
      try {
        await until('JDownloader shows its window', 180, async () => (window = await this.display.window('^JDownloader')), 100);
      } catch (error) {
        // What is on the screen instead, such as a question, for the next run to be made right.
        await this.display.picture('jdownloader-without-window');
        throw await this.explained(error);
      }
    }
    this.readyAt = now();
    if (!window) return;
    this.window = await this.display.resize(window);
  }

  async ready() {
    await remove(this.door);
    await container(this.door, ['--init', '--network', `container:${this.name}`, '--cpuset-cpus', OTHER_CPUS, '--cap-drop', 'ALL',
      '-v', `${here}:/bench:ro`, NODE, 'node', '/bench/forward.mjs']);
    this.address = await addressOf(this.name);
    try {
      await until('JDownloader answers', 180, async () => {
        if (await this.call('/jd/version').then(() => true, () => false)) return true;
        if (!(await running(this.name))) throw new Error('JDownloader ended before it answered');
        return false;
      }, 100);
    } catch (error) {
      await this.picture('jdownloader-no-answer');
      throw await this.explained(error);
    }
    await this.shown();
  }

  /** With a window that it may wait at, and what it says about itself. */
  async explained(error) {
    const at = waitsAt(await this.display?.windows().catch(() => []) ?? []);
    if (at) error.message = `${error.message}: ${redact(at, [hostname()])}`;
    error.found = await this.state();
    return error;
  }

  async configure() {
    const query = { pattern: '.*', returnDescription: false, returnValues: true, returnDefaultValues: true, returnEnumInfo: true };
    const all = await this.call('/config/list', query).catch(() => this.call('/config/list', '.*', false, true, true, true));
    const find = (key) => {
      const found = all.find((e) => e.key.toLowerCase() === key && /GeneralSettings|LinkgrabberSettings/i.test(e.interfaceName));
      if (!found) throw new Error(`JDownloader has no setting ${key}`);
      return found;
    };
    const set = (e, value) => this.call('/config/set', e.interfaceName, e.storage ?? 'null', e.key, value);
    await set(find('linkgrabberautostartenabled'), false); // the benchmark says when it starts
    this.used = {};
    // bDownloader has no limit for each host at first, so with its numbers of connections JDownloader has none either.
    const perHost = all.find((e) => e.key.toLowerCase() === 'maxdownloadsperhostenabled');
    if (perHost && this.settings) await set(perHost, false);
    if (perHost) this.used.perHostLimit = await this.call('/config/get', perHost.interfaceName, perHost.storage ?? 'null', perHost.key);
    for (const [key, name] of Object.entries(LINKS)) {
      const e = find(key);
      if (this.settings) await set(e, this.settings[name]);
      this.used[name] = Number(await this.call('/config/get', e.interfaceName, e.storage ?? 'null', e.key));
      if (this.settings && this.used[name] !== this.settings[name]) throw new Error(`JDownloader did not take the setting ${key}`);
    }
  }

  async count(list) {
    const packages = await this.call(`/${list}/queryPackages`, { childCount: true });
    return { links: packages.reduce((sum, p) => sum + p.childCount, 0), ids: packages.map((p) => p.uuid) };
  }

  /** Into its link grabber, which looks at each link, as for a user. */
  async collect(links) {
    for (const folder of new Set(links.map((link) => link.folder))) {
      const own = links.filter((link) => link.folder === folder).map((link) => link.url);
      // They are in the address of the request, which has a limit.
      while (own.length) {
        const some = own.splice(0, 50).join('\r\n');
        await this.call('/linkgrabberv2/addLinks', { links: some, packageName: folder, destinationFolder: `/data/${folder}`, autostart: false });
      }
    }
    let found;
    await until(`JDownloader has the ${links.length} links`, 600, async () => {
      found = await this.count('linkgrabberv2');
      return found.links === links.length && !(await this.call('/linkgrabberv2/isCollecting'));
    }, links.length > 2000 ? 1000 : 100);
    this.collected = { ids: found.ids, links: links.length };
  }

  /**
   * From there into the download list, to be started by `go`. Its download controller is still on from an earlier run, and
   * would take them at once: it is stopped first. What it was before is returned.
   */
  async queue() {
    const state = () => this.call('/downloadcontroller/getCurrentState').then(String);
    const was = (await state()).replace(/[^A-Z_]/g, '').slice(0, 20);
    await this.call('/downloadcontroller/stop');
    await until('JDownloader has stopped downloading', 60, async () => !/RUNNING|STOPPING|PAUSE/.test(await state()), 100);
    const before = (await this.count('downloadsV2')).links;
    await this.call('/linkgrabberv2/moveToDownloadlist', [], this.collected.ids);
    await until('JDownloader has them in its download list', 120,
      async () => (await this.count('downloadsV2')).links === before + this.collected.links, 100);
    return was;
  }

  go() { return this.call('/downloadcontroller/start'); }
  press() { return this.go(); }

  kill() { return docker('kill', this.name); }

  /** Starts the program again, as a user would. Whether it then goes on by itself is for bench.mjs to see. */
  async resume() {
    await docker('start', this.name);
    await this.ready();
  }

  /** Every part of it is asked for on its own: one that does not answer is recorded, and does not hide the others. */
  /** Only once it runs again: its saved list has its own format, which we do not read. */
  async saved(when) {
    if (when !== 'restarted') return undefined;
    const links = await this.call('/downloadsV2/queryLinks', { bytesLoaded: true });
    return { links: links.length, bytes: links.reduce((sum, l) => sum + (l.bytesLoaded ?? 0), 0) };
  }

  async state() {
    const words = (text) => String(text ?? '').replace(/[^A-Za-z0-9 .,:_()%/-]/g, '?').slice(0, 80);
    const said = (work) => work().catch((error) => words(error.message));
    const query = { bytesLoaded: true, bytesTotal: true, enabled: true, finished: true, running: true, status: true };
    // Of what Java printed, only the names of its errors: other lines hold identifiers.
    let errors = [];
    try { errors = readFileSync(join(this.work, 'console.txt'), 'utf8').match(/\b[\w.]+(Error|Exception)\b/g) ?? []; } catch { /* without a window nothing is kept */ }
    const own = await run('docker', ['logs', '--tail', '5', this.name]).then((said) => `${said.stdout}${said.stderr}`, () => '');
    return {
      errors: [...new Set(errors)].slice(-5),
      printed: own.split('\n').filter(Boolean).slice(-5).map((line) => redact(line, [hostname()])),
      container: await said(() => docker('inspect', '-f', '{{.State.Status}}', this.name)),
      controller: await said(async () => words(await this.call('/downloadcontroller/getCurrentState'))),
      links: await said(async () => (await this.call('/downloadsV2/queryLinks', query)).slice(0, 5).map((l) => ({
        name: words(l.name), loaded: l.bytesLoaded, total: l.bytesTotal, enabled: l.enabled, finished: l.finished, running: l.running, status: words(l.status),
      }))),
      // A question that waits for its user would keep it from going on.
      dialogs: await said(async () => (await this.call('/dialogs/list')).length),
    };
  }

  async still(links) {
    const found = (await this.count('linkgrabberv2')).links;
    if (found !== links) throw new Error(`JDownloader has ${found} of ${links} links`);
  }

  async idle(links) {
    await this.open();
    if (links.length) await this.collect(links);
  }

  async close() {
    await remove(this.door);
    await remove(this.name);
    await this.display?.close();
  }
}
