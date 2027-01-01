// The screen that a program with a window runs on: an X server in a container of its own, so that what it uses is not
// counted for the program, and a user's hands. The programs' containers share its socket and its shared memory.
import { chmodSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { OTHER_CPUS, SCREEN, WINDOW } from '../cases.mjs';
import { container, docker, remove, until } from '../tools.mjs';

export class Desktop {
  /** `image` has the X server and xdotool. `work` gets its socket, and `pictures` the screenshots. */
  constructor(name, { image, work, pictures }) {
    Object.assign(this, { name, image, pictures, socket: join(work, 'x11') });
  }

  /** The arguments of `docker run` for a program that shows its window there. */
  args() { return ['--ipc', `container:${this.name}`, '-v', `${this.socket}:/tmp/.X11-unix`, '-e', 'DISPLAY=:7']; }

  async open() {
    await this.close();
    rmSync(this.socket, { recursive: true, force: true });
    mkdirSync(this.socket, { recursive: true });
    chmodSync(this.socket, 0o1777);
    mkdirSync(this.pictures, { recursive: true });
    await container(this.name, ['--init', '--network', 'none', '--ipc', 'shareable', '--cpuset-cpus', OTHER_CPUS,
      '--user', `${process.getuid()}:${process.getgid()}`, '--cap-drop', 'ALL', '-v', `${this.socket}:/tmp/.X11-unix`,
      '-v', `${this.pictures}:/pictures`, '-e', 'DISPLAY=:7', this.image,
      'Xvfb', ':7', '-screen', '0', `${SCREEN}x24`, '-nolisten', 'tcp']);
    await until('the screen is there', 30, () => this.run('xdotool', 'getdisplaygeometry').then(() => true, () => false), 100);
  }

  run(...command) { return docker('exec', this.name, ...command); }

  /** The largest window that is shown and has this in its name, or nothing. */
  async window(name) {
    const found = await this.run('xdotool', 'search', '--onlyvisible', '--name', name).catch(() => '');
    let largest;
    for (const id of found.split('\n').filter(Boolean)) {
      const [width, height] = await this.size(id).catch(() => [0, 0]);
      if (!largest || width * height > largest.area) largest = { id, area: width * height };
    }
    return largest?.id;
  }

  async size(id) {
    const said = await this.run('xdotool', 'getwindowgeometry', id);
    return /Geometry: (\d+)x(\d+)/.exec(said).slice(1).map(Number);
  }

  /** The same size for every program, so that each has as many points to draw. What it then has is returned. */
  async resize(id) {
    await this.run('xdotool', 'windowsize', id, ...WINDOW.map(String));
    await new Promise((done) => setTimeout(done, 300));
    return (await this.size(id)).join('x');
  }

  /** A click of the user at this place in the window. */
  click(id, x, y) { return this.run('xdotool', 'mousemove', '--window', id, String(x), String(y), 'click', '1'); }

  picture(file) { return this.run('import', '-window', 'root', `/pictures/${file}.png`).catch(() => {}); }

  close() { return remove(this.name); }
}
