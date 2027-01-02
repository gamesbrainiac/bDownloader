// The desktop that a program with a window runs on: an X server and a system tray, as every desktop has one, in a
// container of its own, so that what they use is not counted for the program. The programs' containers share its socket and its shared memory.
import { chmodSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { OTHER_CPUS, SCREEN, WINDOW } from '../cases.mjs';
import { container, docker, remove, until } from '../tools.mjs';

// Which window holds the place of the system tray, where a program looks for one: nothing else tells that a tray is there.
const TRAY_OWNER = "from Xlib import display\nd = display.Display()\nowner = d.get_selection_owner(d.intern_atom('_NET_SYSTEM_TRAY_S0'))\n" +
  "raise SystemExit(0 if getattr(owner, 'id', owner) else 1)";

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
    // In the corner at the top, where no program's window is. JDownloader shows its questions at the bottom.
    await docker('exec', '-d', this.name, 'stalonetray', '--geometry', '1x1-0+0');
    await until('the desktop has a system tray', 30, () => this.run('python3', '-I', '-c', TRAY_OWNER).then(() => true, () => false), 100);
  }

  run(...command) { return docker('exec', this.name, ...command); }

  /** Every window that has a name or a size to speak of, also the hidden ones. */
  async windows() {
    const ids = async (...args) => (await this.run('xdotool', 'search', ...args, '--name', '').catch(() => '')).split('\n').filter(Boolean);
    const found = [];
    for (const id of await ids()) {
      const [width, height] = await this.size(id).catch(() => [0, 0]);
      const title = await this.run('xdotool', 'getwindowname', id).catch(() => '');
      // Without the screen itself, and the helpers that a toolkit makes without a name.
      if (width > 20 && height > 20 && (title || (width >= 100 && `${width}x${height}` !== SCREEN))) found.push({ id, title, width, height });
    }
    const shown = new Set(await ids('--onlyvisible'));
    return found.map((w) => ({ ...w, shown: shown.has(w.id) }));
  }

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

  picture(file) { return this.run('import', '-window', 'root', `/pictures/${file}.png`).catch(() => {}); }

  close() { return remove(this.name); }
}
