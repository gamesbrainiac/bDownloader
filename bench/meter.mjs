// The processor time and the memory of a container, from the kernel's own counters.
import { existsSync, readFileSync } from 'node:fs';
import { pidOf } from './tools.mjs';

const number = (path, key) => Number(new RegExp(`^${key} (\\d+)$`, 'm').exec(readFileSync(path, 'utf8'))?.[1] ?? NaN);

/** The files with the counters, for both versions of Linux's control groups. */
function counters(pid) {
  const groups = readFileSync(`/proc/${pid}/cgroup`, 'utf8');
  const v1 = (name) => new RegExp(`^\\d+:(?:[^:]*,)?${name}(?:,[^:]*)?:(.*)$`, 'm').exec(groups)?.[1];
  const cpu = v1('cpuacct');
  if (cpu) {
    const memory = `/sys/fs/cgroup/memory${v1('memory')}/memory.stat`;
    return {
      cpu: () => Number(readFileSync(`/sys/fs/cgroup/cpuacct${cpu}/cpuacct.usage`, 'utf8')) / 1e9,
      memory: () => number(memory, 'total_rss'),
    };
  }
  const folder = `/sys/fs/cgroup${/^0::(.*)$/m.exec(groups)[1]}`;
  if (!existsSync(`${folder}/cpu.stat`)) throw new Error('this machine has no counters for containers');
  return { cpu: () => number(`${folder}/cpu.stat`, 'usage_usec') / 1e6, memory: () => number(`${folder}/memory.stat`, 'anon') };
}

/** `memory` is what the programs hold themselves, without the files that the kernel keeps for them. */
export class Meter {
  static async of(name) {
    const meter = new Meter();
    meter.counters = counters(await pidOf(name));
    return meter;
  }

  /** From here on, `read` gives the processor time since, and the most memory. With `from`, the time since then. */
  start(from = this.counters.cpu()) {
    clearInterval(this.timer);
    this.from = from;
    this.samples = [];
    const sample = () => { try { this.samples.push(this.counters.memory()); } catch { /* it has ended */ } };
    sample();
    this.timer = setInterval(sample, 100);
  }

  read() {
    return { cpu_s: this.counters.cpu() - this.from, memory_peak: Math.max(...this.samples), memory_now: this.counters.memory() };
  }

  stop() { clearInterval(this.timer); }
}
