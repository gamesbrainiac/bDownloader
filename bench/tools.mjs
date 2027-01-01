// Small helpers of the benchmark.
import { execFile, execFileSync } from 'node:child_process';
import { get } from 'node:http';
import { promisify } from 'node:util';

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
export const run = promisify(execFile);
export const docker = async (...args) => (await run('docker', args, { maxBuffer: 1 << 26 })).stdout.trim();
export const now = () => performance.timeOrigin + performance.now();

// What was started, so that it ends with the benchmark, however that ends.
const names = new Set();
export async function container(name, args) {
  names.add(name);
  await docker('run', '-d', '--name', name, ...args);
}
export async function remove(name) {
  await docker('rm', '-f', '-v', name).catch(() => {});
  names.delete(name);
}
process.on('exit', () => {
  if (names.size) try { execFileSync('docker', ['rm', '-f', '-v', ...names], { stdio: 'ignore' }); } catch { /* not there */ }
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1));

/** Waits until `test` gives something, or fails after `seconds`. */
export async function until(what, seconds, test, every = 50) {
  const end = now() + seconds * 1000;
  for (;;) {
    const found = await test();
    if (found) return found;
    if (now() > end) throw new Error(`${what}: not within ${seconds} s`);
    await sleep(every);
  }
}

/** An HTTP request without a proxy, past Node's own rules for the Host header. */
export function ask(url, headers = {}, seconds = 120) {
  return new Promise((done, failed) => {
    const request = get(url, { headers, timeout: seconds * 1000, agent: false }, (response) => {
      const parts = [];
      response.on('data', (part) => parts.push(part));
      response.on('end', () => done({ status: response.statusCode, body: Buffer.concat(parts).toString() }));
      response.on('error', failed);
    });
    request.on('timeout', () => request.destroy(new Error(`no answer within ${seconds} s`)));
    request.on('error', failed);
  });
}

export const addressOf = (name) =>
  docker('inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', name);
export const pidOf = (name) => docker('inspect', '-f', '{{.State.Pid}}', name);
