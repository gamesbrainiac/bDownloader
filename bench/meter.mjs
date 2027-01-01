// The processor time and the memory of a container, from the kernel's own counters.
import { execFileSync } from 'node:child_process';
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
      processes: `/sys/fs/cgroup/cpuacct${cpu}/cgroup.procs`,
      cpu: () => Number(readFileSync(`/sys/fs/cgroup/cpuacct${cpu}/cpuacct.usage`, 'utf8')) / 1e9,
      memory: () => number(memory, 'total_rss') + number(memory, 'total_shmem'),
    };
  }
  const folder = `/sys/fs/cgroup${/^0::(.*)$/m.exec(groups)[1]}`;
  if (!existsSync(`${folder}/cpu.stat`)) throw new Error('this machine has no counters for containers');
  return { processes: `${folder}/cgroup.procs`, cpu: () => number(`${folder}/cpu.stat`, 'usage_usec') / 1e6, memory: () => number(`${folder}/memory.stat`, 'anon') + number(`${folder}/memory.stat`, 'shmem') };
}

/** `memory` is what the programs hold themselves, shared memory too, without the files that the kernel keeps for them. */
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

  /**
   * What is in memory now with the files of the programs and their libraries, which `memory` leaves out: the sum of each
   * process's proportional set size. The kernel shows it to root and to the user whose processes they are.
   */
  resident() {
    let sum = 0;
    for (const pid of readFileSync(this.counters.processes, 'utf8').split('\n').filter(Boolean)) {
      const path = `/proc/${pid}/smaps_rollup`;
      let text;
      try {
        text = readFileSync(path, 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT') continue;
        text = execFileSync('sudo', ['-n', 'cat', path], { encoding: 'utf8' });
      }
      sum += 1024 * Number(/^Pss:\s+(\d+) kB$/m.exec(text)?.[1] ?? 0);
    }
    return sum;
  }

  stop() { clearInterval(this.timer); }
}
