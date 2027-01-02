// The server of the benchmark and the network in front of it: apps/fakehost behind HAProxy, in a Docker network without
// a way out.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { connect as dial } from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { OTHER_CPUS } from './cases.mjs';
import { untilQuiet } from './rounds.mjs';
import { addressOf, ask, container, docker, now, pidOf, remove, run, sleep, until } from './tools.mjs';

const UBUNTU = 'ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09';
const HAPROXY = 'haproxy:3.2-alpine@sha256:8599e41b8a250dbec0e12c70f3a824cd3e447354aacc0083c27cfbec8cd0bcf5';

const as = process.getuid() === 0 ? [] : ['sudo', '-n'];
const root = (...args) => run([...as, ...args][0], [...as, ...args].slice(1));

/** What one TCP connection segment carries, and the constant of Mathis' formula for what one connection gets where packets are lost. */
const SEGMENT = 1448;
const MATHIS = Math.sqrt(1.5);
/** How the server sends: as Linux does unless it is told otherwise. BBR, which some machines have instead, hardly slows down on a loss. */
export const CONGESTION = 'cubic';

/**
 * What `connections` of them should carry together on the network `wanted`, in Mbit/s: its limit, and where packets are lost,
 * not more than each one's segment * sqrt(3/2) / (round trip * sqrt(loss)) (Mathis and others, 1997). CUBIC keeps to that
 * where the round trip is this short.
 */
export function expected({ delay, rate, loss }, connections) {
  if (!loss) return rate;
  const one = (SEGMENT * 8 * MATHIS) / ((delay / 1000) * Math.sqrt(loss / 100)) / 1e6;
  return Math.min(rate, connections * one);
}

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
    const inside = (...args) => root('nsenter', '-t', server.pid, '-n', ...args);
    // Set on its route, as a container may not change the setting for the whole of it everywhere.
    const route = (await inside('ip', '-o', '-4', 'route', 'show', 'dev', 'eth0', 'scope', 'link')).stdout.trim().split(/\s+/);
    await inside('ip', 'route', 'change', ...route, 'dev', 'eth0', 'scope', 'link', 'congctl', CONGESTION);
    // Linux remembers how a connection to an address went, and an app's container often gets the address of the one before.
    await inside('sysctl', '-q', '-w', 'net.ipv4.tcp_no_metrics_save=1');
    server.log = spawn('docker', ['logs', '-f', server.front], { stdio: ['ignore', 'pipe', 'ignore'] });
    createInterface({ input: server.log.stdout }).on('line', (line) => {
      const [begin, end, bytes, status, how, method, path, range] = line.split(' ');
      if (path?.startsWith('/')) server.answers.push({ begin: +begin, end: +end, bytes: +bytes, status: +status, how, method, path, range });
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
  /** The most file requests at once since then, how many are open now, how many came in all, and what the first asked for. */
  async seen() {
    const { peak, open, requests } = JSON.parse(await this.own('/log'));
    return { peak, open, requests: requests.length, asked: requests.slice(0, 12).map((r) => `${r.method} ${r.range} ${r.status}`) };
  }

  /** The bytes that the server has sent, from the kernel. */
  sentBytes() { return Number(/^\s*eth0:\s*(.*)$/m.exec(readFileSync(`/proc/${this.pid}/net/dev`, 'utf8'))[1].split(/\s+/)[8]); }

  /** Until nothing is asked for and nothing is sent, such as after links were given: see `untilQuiet`. */
  quiet() {
    return untilQuiet({ look: () => this.seen(), sent: () => this.sentBytes(), hangUp: () => this.hangUp() });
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

  /**
   * Measures the network from a container like the apps', and fails if it is not as `wanted`. Each container first makes
   * one request that does not count: its first packet also has to ask for the server's hardware address (ARP), whose answer
   * is delayed like all that the server sends, and that would count the delay twice.
   */
  async measure(wanted, image, limits) {
    const curl = (command) => docker('run', '--rm', '--network', this.network, '--cpuset-cpus', limits.cpus, image, 'sh', '-c',
      `curl -s -o /dev/null http://files.test/health; ${command}`);
    const one = (await curl('curl -s -o /dev/null -w "%{time_connect} %{time_namelookup}" http://files.test/health')).split(' ').map(Number);
    const connect = (one[0] - one[1]) * 1000;
    const problems = [];
    if (wanted.delay && !(connect > wanted.delay * 0.9 && connect < wanted.delay * 1.3)) problems.push(`a round trip takes ${connect.toFixed(1)} ms`);
    // With a limit, all connections run for the same 10 s, so their speeds add up. Where packets are lost, it is measured
    // twice: with too few connections to fill the network, which shows the loss and the delay, and with enough, which shows the limit.
    const speed = async (connections) => {
      const each = `curl -s -o /dev/null ${wanted.rate ? '--max-time 10 ' : ''}-w "%{speed_download}\\n" http://files.test/run-0/files/2000000000/measure.bin`;
      const speeds = await curl(`for n in $(seq ${connections}); do ${each} & done; wait`);
      return speeds.split('\n').reduce((sum, line) => sum + Number(line), 0) * 8 / 1e6;
    };
    const by = {};
    for (const connections of wanted.loss ? [8, 32] : wanted.rate ? [8] : [1]) {
      const found = by[connections] = await speed(connections);
      if (!wanted.rate) continue;
      const should = expected(wanted, connections);
      const [least, most] = [0.6 * should, Math.min(1.3 * should, 1.1 * wanted.rate)];
      if (!(found > least && found < most)) {
        problems.push(`${connections} connections carry ${found.toFixed(0)} Mbit/s, and should carry ${least.toFixed(0)} to ${most.toFixed(0)}`);
      }
    }
    const most = Math.max(...Object.keys(by).map(Number));
    const found = { connect_ms: connect, megabit_s: by[most], connections: most, by_connections: by };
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

  /** What the front's admin socket says to one command. */
  admin(command) {
    return new Promise((done, failed) => {
      let said = '';
      const socket = dial(9999, this.address, () => socket.write(`${command}\n`));
      socket.on('data', (data) => { said += data; }).on('end', () => done(said)).on('error', failed);
      socket.setTimeout(5000, () => socket.destroy(new Error('the front does not answer')));
    });
  }

  /** Ends every connection of a program at the front. The front then writes what it sent on it. */
  async hangUp() {
    const open = (await this.admin('show sess')).split('\n').filter((line) => / fe=files /.test(line));
    for (const line of open) await this.admin(`shutdown session ${line.split(':')[0]}`);
  }

  /**
   * The front's log of all that was asked since `since`, once it has as many lines as the server counted requests. The
   * front writes a line when an answer ends, and a program may leave a connection open after it has its files: then the
   * connections are ended here, and those answers are `held`. `evidence` is what the server and the log had before.
   */
  async complete(since) {
    const logged = () => this.answers.filter((a) => a.begin >= since - 1 && a.path !== '/health');
    const all = async () => {
      const from = now();
      let seen = await this.seen();
      while (logged().length < seen.requests && now() - from < 5000) {
        await sleep(200);
        seen = await this.seen();
      }
      // A moment longer, for a line that is on its way.
      await sleep(300);
      return this.seen();
    };
    let seen = await all();
    let evidence;
    if (logged().length < seen.requests) {
      evidence = { server: seen.asked, log: logged().map((a) => `${a.method} ${a.range ?? ''} ${a.status} ${a.bytes} ${a.how}`).slice(0, 12) };
      await this.hangUp();
      seen = await all();
    }
    const answers = logged();
    if (answers.length !== seen.requests) {
      const error = new Error(`the log has ${answers.length} of ${seen.requests} answers`);
      error.found = evidence;
      throw error;
    }
    // `K`: the front ended it because it was told to.
    return { answers, peak: seen.peak, held: answers.filter((a) => a.how?.startsWith('K')), evidence };
  }

  async stop() {
    this.log?.kill();
    await remove(this.front);
    await remove(this.host);
    await docker('network', 'rm', this.network).catch(() => {});
  }
}
