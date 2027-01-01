// JDownloader's side: the unmodified program, installed by docker/jdownloader/install.sh and driven through its local API.
// bdownloader.mjs says what an adapter has. With `folder: 'standin'`, a small program of ours (standin.mjs) takes its place,
// to try the benchmark where JDownloader cannot be installed.
//
// The log is public: of the program's answers, only numbers and names that we gave are printed.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OTHER_CPUS } from '../cases.mjs';
import { addressOf, ask, container, docker, remove, run, until } from '../tools.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const NODE = 'node@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e';
const LINKS = { maxsimultanedownloads: 'atOnce', maxchunksperfile: 'perFile' };

export class JDownloader {
  static warm = true;

  constructor(options) {
    Object.assign(this, options);
    this.door = `${this.name}-door`;
  }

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

  /** A new copy of the installed folder, so that nothing is left of an earlier run. */
  async open() {
    await this.close();
    rmSync(this.work, { recursive: true, force: true });
    mkdirSync(this.work, { recursive: true });
    const args = ['--cpuset-cpus', this.limits.cpus, '--memory', this.limits.memory, '--memory-swap', this.limits.memory, '-v', `${this.downloads}:/data`];
    if (this.folder === 'standin') {
      await container(this.name, ['--init', '--network', this.network, '--user', `${process.getuid()}:${process.getgid()}`, ...args,
        '-v', `${here}:/bench:ro`, NODE, 'node', '/bench/standin.mjs']);
    } else {
      execFileSync('cp', ['-a', `${this.folder}/.`, this.work]);
      // Java's own choice of its heap in place of the 600 MB that docker/jdownloader sets: an app's user has no such limit.
      await remove(this.name);
      await run(join(here, '..', '..', 'docker', 'jdownloader', 'run.sh'),
        [this.work, this.name, ...args, '-e', 'JAVA_TOOL_OPTIONS=-Djava.awt.headless=true'],
        { env: { ...process.env, JD_NETWORK: this.network } });
    }
    await this.ready();
    await this.configure();
  }

  async ready() {
    await remove(this.door);
    await container(this.door, ['--init', '--network', `container:${this.name}`, '--cpuset-cpus', OTHER_CPUS, '--cap-drop', 'ALL',
      '-v', `${here}:/bench:ro`, NODE, 'node', '/bench/forward.mjs']);
    this.address = await addressOf(this.name);
    await until('JDownloader answers', 180, () => this.call('/jd/version').then(() => true, () => false), 100);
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

  /** Through its link grabber, which looks at each link, as for a user. */
  async give(links) {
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
    const before = (await this.count('downloadsV2')).links;
    await this.call('/linkgrabberv2/moveToDownloadlist', [], found.ids);
    await until('JDownloader has them in its download list', 120, async () => (await this.count('downloadsV2')).links === before + links.length, 100);
  }

  go() { return this.call('/downloadcontroller/start'); }

  kill() { return docker('kill', this.name); }

  async resume() {
    await docker('start', this.name);
    await this.ready();
    await this.go();
  }

  async idle(links) {
    await this.open();
    if (links.length) await this.give(links);
  }

  async close() {
    await remove(this.door);
    await remove(this.name);
  }
}
