// The server of the benchmark and the network in front of it: apps/fakehost behind HAProxy, in a Docker network without
// a way out.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { OTHER_CPUS } from './cases.mjs';
import { addressOf, ask, container, docker, now, pidOf, remove, run, sleep, until } from './tools.mjs';

const UBUNTU = 'ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09';
const HAPROXY = 'haproxy:3.2-alpine@sha256:8599e41b8a250dbec0e12c70f3a824cd3e447354aacc0083c27cfbec8cd0bcf5';

const as = process.getuid() === 0 ? [] : ['sudo', '-n'];
const root = (...args) => run([...as, ...args][0], [...as, ...args].slice(1));

export class Server {
  /** `program` is a release build of bd.fakehost. `name` begins every container's name. */
  static async start(name, program, here) {
    const server = new Server();
    Object.assign(server, { network: name, host: `${name}-host`, front: `${name}-front`, answers: [] });
    await docker('network', 'create', '--internal', name);
    await container(server.host, ['--network', name, '--network-alias', 'files.test', '--cpuset-cpus', OTHER_CPUS, '--cap-drop', 'ALL',
      '--sysctl', 'net.ipv4.ip_unprivileged_port_start=0', '-v', `${program}:/fakehost:ro`, UBUNTU, '/fakehost']);
    await container(server.front, ['--network', `container:${server.host}`, '--cpuset-cpus', OTHER_CPUS, '--cap-drop', 'ALL',
      '-v', `${join(here, 'haproxy.cfg')}:/usr/local/etc/haproxy/haproxy.cfg:ro`, HAPROXY]);
    server.address = await addressOf(server.host);
    server.pid = await pidOf(server.host);
    server.log = spawn('docker', ['logs', '-f', server.front], { stdio: ['ignore', 'pipe', 'ignore'] });
    createInterface({ input: server.log.stdout }).on('line', (line) => {
      const [begin, end, bytes, status, how, method, path] = line.split(' ');
      if (path?.startsWith('/')) server.answers.push({ begin: +begin, end: +end, bytes: +bytes, status: +status, how, method, path });
    });
    await until('the server answers', 20, () => ask(`http://${server.address}/health`).then((a) => a.status === 200, () => false));
    return server;
  }

  /** The address that the apps use, also after one of them has started again. */
  url(folder, file) { return `http://files.test/${folder}/files/${file.size}/${file.name}`; }

  async sha256(file) { return (await this.own(`/sha256/${file.size}/${file.name}`)).trim(); }

  async own(path) {
    const { status, body } = await ask(`http://${this.address}:8080${path}`);
    if (status !== 200) throw new Error(`${path}: status ${status}`);
    return body;
  }

  resetPeak() { return this.own('/log/reset'); }
  /** The most file requests at once since then, and how many requests came in all. */
  async seen() {
    const { peak, requests } = JSON.parse(await this.own('/log'));
    return { peak, requests: requests.length };
  }

  /** The answers for files of this folder that began at `from` or later. */
  answersFor(folder, from = 0) {
    return this.answers.filter((a) => a.begin >= from && a.path.startsWith(`/${folder}/files/`));
  }

  async tc(...args) { return (await root('nsenter', '-t', this.pid, '-n', 'tc', ...args)).stdout; }

  /** Delay, speed and loss for what the server sends. What it receives is not changed, so each round trip has the delay once. */
  async shape({ delay, rate, loss }) {
    await this.tc('qdisc', 'del', 'dev', 'eth0', 'root').catch(() => {});
    const shaped = Boolean(delay || rate || loss);
    // Without this, the kernel hands over up to 64 KB at once, and each loss would be of 40 packets.
    await root('nsenter', '-t', this.pid, '-n', 'ip', 'link', 'set', 'dev', 'eth0', 'gso_max_segs', shaped ? '1' : '65535');
    if (!shaped) return;
    await this.tc('qdisc', 'add', 'dev', 'eth0', 'root', 'netem', 'limit', '1000', ...(delay ? ['delay', `${delay}ms`] : []),
      ...(rate ? ['rate', `${rate}mbit`] : []), ...(loss ? ['loss', `${loss}%`] : []));
  }

  /** Measures the network from a container like the apps', and fails if it is not as `wanted`. */
  async measure(wanted, image, limits) {
    const size = wanted.rate ? 25_000_000 : 2_000_000_000;
    const curl = (url, many = 1) => docker('run', '--rm', '--network', this.network, '--cpuset-cpus', limits.cpus, image, 'sh', '-c',
      `for n in ${Array.from({ length: many }, (_, n) => n).join(' ')}; do curl -s -o /dev/null -w "%{time_connect} %{speed_download} %{time_namelookup}\\n" ${url} & done; wait`);
    const one = (await curl('http://files.test/health')).split(' ').map(Number);
    const connect = (one[0] - one[2]) * 1000;
    // Several at once, because one connection alone does not fill a network that loses packets.
    const speeds = (await curl(`http://files.test/run-0/files/${size}/measure.bin`, wanted.rate ? 8 : 1)).split('\n').map((l) => +l.split(' ')[1]);
    const found = { connect_ms: connect, megabit_s: speeds.reduce((a, b) => a + b, 0) * 8 / 1e6 };
    const problems = [];
    if (wanted.delay && !(connect > wanted.delay * 0.9 && connect < wanted.delay * 1.3)) problems.push(`a round trip takes ${connect.toFixed(1)} ms`);
    if (wanted.rate && !(found.megabit_s > wanted.rate * 0.6 && found.megabit_s < wanted.rate * 1.1)) problems.push(`it carries ${found.megabit_s.toFixed(0)} Mbit/s`);
    if (wanted.rate || wanted.loss) {
      const sent = /Sent (\d+) bytes (\d+) pkt \(dropped (\d+)/.exec(await this.tc('-s', 'qdisc', 'show', 'dev', 'eth0'));
      const [bytes, packets, dropped] = sent.slice(1).map(Number);
      found.packet_bytes = bytes / packets;
      found.loss_percent = (100 * dropped) / (packets + dropped);
      if (found.packet_bytes > 1600) problems.push(`a packet has ${found.packet_bytes.toFixed(0)} bytes`);
      if (wanted.loss && !(found.loss_percent > wanted.loss * 0.7 && found.loss_percent < wanted.loss * 2)) problems.push(`it loses ${found.loss_percent.toFixed(2)}%`);
    }
    return { found, problems };
  }

  /** Waits until all answers of the folder are in the log, and a moment longer. */
  async quiet(folder) {
    let last = -1;
    const from = now();
    while (now() - from < 10_000) {
      const count = this.answersFor(folder).length;
      if (count === last) return;
      last = count;
      await sleep(300);
    }
  }

  async stop() {
    this.log?.kill();
    await remove(this.front);
    await remove(this.host);
    await docker('network', 'rm', this.network).catch(() => {});
  }
}
