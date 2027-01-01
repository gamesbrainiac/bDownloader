// bDownloader's side: docker/headless, the app's engine, queue and both network backends without a window. When the app has its
// command line, only this file has to change.
//
// An adapter is a class with what bench.mjs calls:
//   open(options)     starts the app. Until `ready` it cannot take a download
//   give(links)       hands over links [{ url, folder }], ready to start
//   go()              lets them start
//   kill(), resume()  ends the app at once; starts it again and goes on
//   idle(links)       the app is open, has these links, and runs none
//   close()           ends it and removes its container
// `name` is the container to measure, and `warm` says whether one process can do several runs.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { container, docker, remove, until } from '../tools.mjs';

const UBUNTU = 'ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09';

export class BDownloader {
  static warm = false;

  constructor(options) { Object.assign(this, options); }

  args() {
    const user = `${process.getuid()}:${process.getgid()}`;
    return ['--network', this.network, '--cpuset-cpus', this.limits.cpus, '--memory', this.limits.memory, '--memory-swap', this.limits.memory,
      '--user', user, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '-v', `${this.program}:/program:ro`,
      '-v', `${this.work}:/work`, '-v', `${this.downloads}:/data`, UBUNTU];
  }

  // It is over when its list is done, so each run is a start. The start is counted as part of the run.
  async open() {
    const same = this.settings;
    // docker/headless has no way to set them. They are the app's first settings.
    if (same && (same.atOnce !== 3 || same.perFile !== 4)) throw new Error('bDownloader cannot be given other settings yet');
    rmSync(join(this.work, 'state'), { recursive: true, force: true });
    mkdirSync(this.work, { recursive: true });
    writeFileSync(join(this.work, 'ca.pem'), readFileSync('/etc/ssl/certs/ca-certificates.crt'));
  }

  async give(links) {
    rmSync(join(this.work, 'state'), { recursive: true, force: true });
    for (const folder of new Set(links.map((link) => link.folder))) {
      writeFileSync(join(this.work, 'links'), links.filter((link) => link.folder === folder).map((link) => `user ${link.url}\n`).join(''));
      await docker('run', '--rm', ...this.args(), '/program', 'add', '/work/state', `/data/${folder}`, '/work/links');
    }
  }

  async start(...command) {
    await remove(this.name);
    rmSync(join(this.work, 'exit'), { force: true });
    // The shell stays when the program has ended, so that its counters can still be read.
    await container(this.name, ['--init', ...this.args(), 'sh', '-c', '"$@" >/work/said 2>&1; echo $? >/work/exit; exec sleep 100000', 'sh',
      '/program', ...command]);
  }

  go() { return this.start('run', '/work/state', '/work/ca.pem', '0'); }

  async ended() {
    await until('bDownloader ends', 30, () => existsSync(join(this.work, 'exit')));
    const code = readFileSync(join(this.work, 'exit'), 'utf8').trim();
    if (code !== '0') throw new Error(`bDownloader ended with ${code}`);
  }

  kill() { return docker('kill', this.name); }
  resume() { return this.go(); }

  async idle(links) {
    await this.open();
    if (links.length) {
      await this.give(links);
      const path = join(this.work, 'state', 'downloads.json');
      const saved = readFileSync(path, 'utf8');
      const paused = saved.replaceAll('"phase":"Waiting"', '"phase":{"Paused":{"reason":"User"}}');
      if (paused === saved) throw new Error('the saved list is not as expected');
      writeFileSync(path, paused);
    }
    await this.start('hold', '/work/state', '/work/ca.pem');
    if (existsSync(join(this.work, 'exit'))) throw new Error('bDownloader did not stay open');
  }

  close() { return remove(this.name); }
}
