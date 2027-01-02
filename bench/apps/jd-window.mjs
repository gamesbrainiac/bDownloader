// How JDownloader is started with its window, in every way that could work. The benchmark uses WAY. `./run --only-start`
// tries them all and prints what each does (start.mjs).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { container, docker, remove, sleep, until } from '../tools.mjs';

const PLAIN = 'exec java -jar JDownloader.jar -norestart >>/jd/console.txt 2>&1';

export const WAYS = {
  // As docker/jdownloader/common.sh starts it, but on a screen and with a network.
  'as-measured': { script: PLAIN },
  // If the first process hands over to a second one and ends, the container would end with it.
  kept: { script: 'java -jar JDownloader.jar -norestart >>/jd/console.txt 2>&1; while grep -qx java /proc/[0-9]*/comm; do sleep 1; done' },
  // The installation had no screen. If the first start with one needs the network, it gets it once, as at the installation.
  'first-start': { script: PLAIN, firstStart: true },
  // Not for measuring: the same in every way but without a window, to tell whether the window is what fails.
  'no-window': { script: PLAIN, window: false, env: ['-e', 'JAVA_TOOL_OPTIONS=-Djava.awt.headless=true'] },
};
export const WAY = 'as-measured';

/** The arguments of `docker run`: `work` has the installed folder, and `more` has limits and volumes. */
export const windowRun = (way, { network, work, display, image, more }) => [
  '--init', '--network', network, '--user', `${process.getuid()}:${process.getgid()}`, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
  '-v', `${work}:/jd`, '-w', '/jd', '-e', 'HOME=/jd/home', ...more, ...display.args(), ...(WAYS[way].env ?? []), image, 'sh', '-c', WAYS[way].script,
];

/** What its API answers from inside its container: a status, or why there is none. */
export const api = (name) => docker('exec', name, 'node', '-e',
  "fetch('http://127.0.0.1:3128/jd/version',{signal:AbortSignal.timeout(3000)}).then(r=>console.log(r.status),e=>console.log(e.cause?.code??e.name))")
  .catch(() => 'no container');

export const running = (name) => docker('inspect', '-f', '{{.State.Running}}', name).then((said) => said === 'true', () => false);

/**
 * A copy of `folder` in `into`, started once with a window and a network, until it answers, and stopped again. Made once:
 * a folder that is there already is kept. Gives the folder.
 */
export async function firstStarted({ folder, into, name, display, image, more, before }) {
  if (existsSync(into)) return into;
  mkdirSync(into, { recursive: true });
  execFileSync('cp', ['-a', `${folder}/.`, into]);
  await display.open();
  try {
    await container(name, windowRun('first-start', { network: 'bridge', work: into, display, image, more }));
    await until('the first start ends', 120, async () => (await api(name)) === '200' || !(await running(name)), 1000).catch(() => {});
    // Its window may come after its API.
    await sleep(10_000);
    await before?.();
    await docker('stop', '-t', '60', name).catch(() => {});
  } finally {
    await remove(name);
    await display.close();
  }
  return into;
}
