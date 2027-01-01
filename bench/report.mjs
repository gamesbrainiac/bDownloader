// Makes the tables of a report from results.jsonl: node report.mjs results.jsonl
// It compares medians, and calls an app faster only if the middle halves of its runs and of the other's do not overlap.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The value with this part of the sorted values below it, between two of them if it has to be. */
export function quantile(values, part) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * part;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.ceil(at)] - sorted[low]) * (at - low);
}
export const median = (values) => quantile(values, 0.5);

const spread = (values) => ({ middle: median(values), low: quantile(values, 0.25), high: quantile(values, 0.75), least: Math.min(...values), most: Math.max(...values) });

/** Who needs less, in words. */
export function compare(a, b, [nameA, nameB]) {
  if (a.length < 3 || b.length < 3) return `too few runs to compare (${a.length} and ${b.length})`;
  const [one, other] = [spread(a), spread(b)];
  if (one.low <= other.high && other.low <= one.high) return 'no clear difference';
  const [less, more, name] = one.middle < other.middle ? [one, other, nameA] : [other, one, nameB];
  return `${name} needs less: ${Math.round(100 * (1 - less.middle / more.middle))}%`;
}

const NAMES = {
  bdownloader: 'bDownloader', jdownloader: 'JDownloader, same connections', 'jdownloader-first-settings': 'JDownloader, its first settings',
};
const number = (value, digits = 2) => (Number.isFinite(value) ? value.toFixed(value >= 100 ? 0 : digits) : '-');
const cell = (values, scale = 1, digits = 2) => {
  const known = values.filter(Number.isFinite).map((v) => v * scale);
  if (!known.length) return '-';
  const { middle, least, most } = spread(known);
  return `${number(middle, digits)} (${number(least, digits)} to ${number(most, digits)})`;
};
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`), ''];
const unique = (rows, key) => [...new Set(rows.map((r) => r[key]))];

export function report(rows) {
  const of = (kind) => rows.filter((r) => r.kind === kind);
  const machine = of('machine')[0] ?? {};
  const names = { ...NAMES };
  const lines = ['# Benchmark', ''];
  if (machine.standin) {
    names.jdownloader = 'stand-in, same connections';
    names['jdownloader-first-settings'] = 'stand-in, its first settings';
    lines.push('**This run had no JDownloader.** A small program took its place to try the benchmark, so these numbers say nothing about it.', '');
  }
  if (machine.quick) lines.push('**This was a quick run** with small files. Its numbers mean nothing.', '');
  lines.push(`${machine.processor}, ${machine.processors} processors, ${number(machine.memory / 1e9, 0)} GB, Linux ${machine.linux}. ` +
    `Each app has the processors ${machine.limits?.cpus} and ${machine.limits?.memory} of memory. The disk writes ${number(machine.disk_bytes_s / 1e6, 0)} MB/s. ` +
    `${of('round').length} rounds. Each value is the median, with the least and the most.`, '');

  if (of('round').length < 10 && !machine.quick) lines.push('**Fewer than 10 rounds:** too few for a result to publish.', '');

  lines.push('## Networks, as measured', '', ...table(['Network', 'New connection', 'Speed', 'Loss'],
    of('network').map((n) => [n.network, `${number(n.connect_ms)} ms`, `${number(n.megabit_s, 0)} Mbit/s`, n.loss_percent === undefined ? '-' : `${number(n.loss_percent)}%`])));

  const runs = of('run');
  for (const network of unique(runs, 'network')) {
    for (const load of unique(runs.filter((r) => r.network === network), 'load')) {
      for (const state of ['cold', 'repeated']) {
        const here = runs.filter((r) => r.network === network && r.load === load && r.state === state);
        if (!here.length) continue;
        const entries = Object.keys(names).filter((e) => here.some((r) => r.entry === e));
        const values = (entry, key) => here.filter((r) => r.entry === entry).map((r) => r[key]);
        lines.push(`## ${load} files, ${network} network, ${state === 'cold' ? 'first run after the start' : 'repeated'}`, '',
          ...table(['', 'Runs', 'Seconds', 'Mbit/s', 'Seconds of processor time', 'Most memory, MB', 'Connections at once', 'Requests'],
            entries.map((e) => [names[e], values(e, 'time_s').length, cell(values(e, 'time_s')), cell(values(e, 'megabit_s'), 1, 0), cell(values(e, 'cpu_s')),
              cell(values(e, 'memory_peak'), 1e-6, 0), cell(values(e, 'peak_connections'), 1, 0), cell(values(e, 'requests'), 1, 0)])));
        for (const other of entries.filter((e) => e !== 'bdownloader')) {
          const both = [names.bdownloader, names[other]];
          lines.push(`- Against ${names[other]}. Time: ${compare(values('bdownloader', 'time_s'), values(other, 'time_s'), both)}. ` +
            `Processor time: ${compare(values('bdownloader', 'cpu_s'), values(other, 'cpu_s'), both)}.`);
        }
        lines.push('');
      }
    }
  }

  const grouped = (kind, key, head, cells) => {
    const all = of(kind);
    return unique(all, key).flatMap((value) => [`### ${key}: ${value}`, '', ...table(['', 'Runs', ...head], Object.keys(names)
      .map((e) => [e, all.filter((r) => r[key] === value && r.entry === e)]).filter(([, found]) => found.length)
      .map(([e, found]) => [names[e], found.length, ...cells(found)]))]);
  };
  const cold = runs.filter((r) => r.state === 'cold');
  lines.push('## Start', '', 'From the start of the program to the first request for a file.', '', ...table(['', 'Runs', 'Seconds', 'Of these until it answers'],
    Object.keys(names).map((e) => [e, cold.filter((r) => r.entry === e)]).filter(([, found]) => found.length)
      .map(([e, found]) => [names[e], found.length, cell(found.map((r) => r.start_s)), cell(found.map((r) => r.ready_s))])));
  lines.push('## Killed half way', '', ...grouped('killed', 'network', ['MB downloaded twice', 'Seconds from the new start to the end'],
    (found) => [cell(found.map((r) => r.twice), 1e-6, 1), cell(found.map((r) => r.until_done_s))]));
  lines.push('## Idle', '', ...grouped('idle', 'links', ['Percent of a processor', 'Memory, MB'],
    (found) => [cell(found.map((r) => r.cpu_percent)), cell(found.map((r) => r.memory), 1e-6, 0)]));

  const problems = of('problem');
  lines.push('## Problems', '', ...(problems.length
    ? problems.map(({ kind: _kind, why, ...where }) => `- ${Object.values(where).join(', ')}: ${String(why).split('\n')[0].slice(0, 300)}`)
    : ['None. Every file was the same as the server\'s.']), '');
  return lines.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(report(readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))));
}
