// Makes the tables of a report from results.jsonl: node report.mjs results.jsonl
// It compares medians, and calls an app faster only if the middle halves of its runs and of the other's do not overlap.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tooFew } from './rounds.mjs';

/** The value with this part of the sorted values below it, between two of them if it has to be. */
export function quantile(values, part) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * part;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.ceil(at)] - sorted[low]) * (at - low);
}
export const median = (values) => quantile(values, 0.5);

const spread = (values) => ({ middle: median(values), low: quantile(values, 0.25), high: quantile(values, 0.75), least: Math.min(...values), most: Math.max(...values) });

const NOT_COMPARABLE = [
  '## What is not the same', '',
  '- **Drawing in software.** The windows are on an X server without a graphics card (Xvfb, Mesa): what a graphics card does on a ' +
    'computer costs processor time and memory here. bDownloader draws with Vulkan in software, and that is counted as its own. Java draws ' +
    'through the X server, which does a part of its work: its use is given on its own and counted for nobody, although a part of it is that ' +
    'program\'s. No window manager runs.',
  '- **The programs** do not have the same features. Memory, start and idle are those of each whole program as it is, with its window.',
  '- **Without a window** (`JDownloader without a window`) there is nothing to draw: do not compare it with bDownloader, which has a window. ' +
    'It is in the first 3 rounds only.',
  '- **Memory** leaves out program files and libraries, and what the kernel holds for a program, such as the data that waits in a connection. ' +
    'Memory that a program shares, such as for the pictures of its window, is in it.',
  '- **How links get there.** bDownloader: its command line. JDownloader: its API, where its download controller is stopped before the ' +
    'links are moved to its download list, so that they start with the command. Each looks at every link before it starts.',
  '- **Where files go.** bDownloader puts all into one folder, and its list keeps the finished ones. JDownloader gets a folder for each run.', '',
];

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
  'jdownloader-headless': 'JDownloader without a window, same connections',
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
    names['jdownloader-headless'] = 'stand-in as the entry without a window';
    lines.push('**This run had no JDownloader.** A small program took its place to try the benchmark, so these numbers say nothing about it.', '');
  }
  if (machine.quick) lines.push('**This was a quick run** with small files. Its numbers mean nothing.', '');
  lines.push(`${machine.processor}, ${machine.processors} processors, ${number(machine.memory / 1e9, 0)} GB, Linux ${machine.linux}. ` +
    `The server sends with ${machine.congestion ?? '-'} congestion control. ` +
    `Each app has the processors ${machine.limits?.cpus} and ${machine.limits?.memory} of memory. The disk writes ${number(machine.disk_bytes_s / 1e6, 0)} MB/s. ` +
    `${of('round').length} rounds. Each value is the median, with the least and the most.`, '');

  if (of('round').length < 10 && !machine.quick) lines.push('**Fewer than 10 rounds:** too few for a result to publish.', '');

  lines.push(...NOT_COMPARABLE);
  const speeds = (n) => Object.entries(n.by_connections ?? {}).map(([many, speed]) => `${number(speed, 0)} Mbit/s with ${many}`).join(', ') || '-';
  lines.push('## Networks, as measured', '', ...table(['Network', 'New connection', 'Speed, by connections at once', 'Loss'],
    of('network').map((n) => [n.network, `${number(n.connect_ms)} ms`, speeds(n), n.loss_percent === undefined ? '-' : `${number(n.loss_percent)}%`])),
    'Where packets are lost, one connection gets only a part of the network, so the speed of an app there is also that of its number of connections.', '');

  const runs = of('run');
  for (const network of unique(runs, 'network')) {
    for (const load of unique(runs.filter((r) => r.network === network), 'load')) {
      for (const state of ['cold', 'repeated']) {
        const here = runs.filter((r) => r.network === network && r.load === load && r.state === state);
        if (!here.length) continue;
        const entries = Object.keys(names).filter((e) => here.some((r) => r.entry === e));
        const values = (entry, key) => here.filter((r) => r.entry === entry).map((r) => r[key]);
        lines.push(`## ${load} files, ${network} network, ${state === 'cold' ? 'first run after the start' : 'repeated'}`, '',
          ...table(['', 'Runs', 'Seconds', 'Seconds until done', 'Mbit/s', 'Seconds of processor time', 'Most memory, MB', 'Connections at once', 'Requests',
            'Display server, seconds of processor time'],
            entries.map((e) => [names[e], values(e, 'time_s').length, cell(values(e, 'time_s')), cell(values(e, 'until_done_s')), cell(values(e, 'megabit_s'), 1, 0), cell(values(e, 'cpu_s')),
              cell(values(e, 'memory_peak'), 1e-6, 0), cell(values(e, 'peak_connections'), 1, 0), cell(values(e, 'requests'), 1, 0),
              cell(values(e, 'display_cpu_s'))])));
        for (const other of entries.filter((e) => e !== 'bdownloader')) {
          const both = [names.bdownloader, names[other]];
          lines.push(`- Against ${names[other]}. Time: ${compare(values('bdownloader', 'time_s'), values(other, 'time_s'), both)}. ` +
            `Processor time: ${compare(values('bdownloader', 'cpu_s'), values(other, 'cpu_s'), both)}.`);
        }
        for (const e of entries) {
          const early = values(e, 'early').filter(Boolean).length;
          if (early) {
            lines.push(`- ${names[e]} asked for files before it was told to start, in ${early} of ${values(e, 'early').length} runs. ` +
              'There the time begins with the first of those requests.');
          }
          const held = values(e, 'held').filter((n) => n > 0).length;
          if (held) {
            lines.push(`- ${names[e]} left a connection open after it had its files, in ${held} of ${values(e, 'held').length} runs. ` +
              'There the time ends with the last data that the server sent.');
          }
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
  lines.push('## Start', '', 'From the start of the program\'s container until it has its window, if it has one, and takes commands.', '', ...table(['', 'Runs', 'Seconds'],
    Object.keys(names).map((e) => [e, cold.filter((r) => r.entry === e)]).filter(([, found]) => found.length)
      .map(([e, found]) => [names[e], found.length, cell(found.map((r) => r.ready_s))])));
  lines.push('## Killed half way', '', 'A program that was started again and did not go on by itself had start pressed. The time to the end ' +
    'counts from the first bytes after the new start, however they were asked for. Each program had its links for 30 seconds before ' +
    'they started. "Saved" is what it had of them after the kill: bDownloader\'s from its saved list, JDownloader\'s as it says when it ' +
    'can first be asked after the new start.', '',
    ...grouped('killed', 'network', ['MB downloaded twice', 'Links saved', 'MB saved', 'Start pressed', 'Seconds from the new start until it goes on', 'Seconds from there to the end'],
      (found) => [cell(found.map((r) => r.twice), 1e-6, 1), cell(found.map((r) => r.saved?.links), 1, 0),
        cell(found.map((r) => r.saved?.bytes), 1e-6, 1), `${found.filter((r) => r.pressed).length} of ${found.length}`,
        cell(found.map((r) => r.goes_on_s)), cell(found.map((r) => r.until_done_s))]));
  for (const e of Object.keys(names)) {
    const killed = of('killed').filter((r) => r.entry === e);
    const early = killed.filter((r) => r.early).length;
    if (early) lines.push(`- ${names[e]} downloaded before it was told to start, in ${early} of ${killed.length} kills. There it may not have had time to save its list.`, '');
  }
  lines.push('## Idle', '', 'The links wait in each program\'s link grabber. "Memory" is what the programs hold themselves; the other column also has ' +
    'the parts of their program files and libraries that are in memory.', '',
    ...grouped('idle', 'links', ['Percent of a processor', 'Memory, MB', 'With program files, MB', 'Display server, percent of a processor', 'Window'],
      (found) => [cell(found.map((r) => r.cpu_percent)), cell(found.map((r) => r.memory), 1e-6, 1), cell(found.map((r) => r.resident), 1e-6, 1),
        cell(found.map((r) => r.display_cpu_percent)), unique(found, 'window').map((w) => w ?? 'none').join(', ')]));

  const cases = of('case');
  const where = (r) => `${r.network ? `${r.network}, ${r.load}` : `idle with ${r.links} links`}, ${names[r.entry] ?? r.entry}, round ${r.round}`;
  const bad = cases.filter((c) => c.outcome !== 'measured');
  const stopped = of('stopped')[0];
  const count = (how) => cases.filter((c) => c.outcome === how).length;
  lines.push('## Rounds repeated or missing', '',
    ...(stopped ? [`Rounds ${stopped.after + 1} to ${stopped.wanted} were not begun: they would not have ended in time.`, ''] : []),
    `${count('repeated')} repeated, ${count('missing')} missing, of ${cases.length} cases in all rounds.`, '',
    ...bad.map((c) => `- ${where(c)}: ${c.outcome}: ${String(c.why).split('\n')[0].slice(0, 300)}`), '',
    ...tooFew(cases).map((c) => `**Too few rounds to say anything:** ${where({ ...c, round: `${c.good} of ${c.planned} good` })}.`), '');

  const problems = of('problem');
  lines.push('## Problems', '', ...(problems.length
    ? problems.map(({ kind: _kind, why, found, attempt: _attempt, ...where }) => `- ${Object.values(where).join(', ')}: ${String(why).split('\n')[0].slice(0, 300)}` +
      (found ? `\n\n      ${JSON.stringify(found).slice(0, 2000)}\n` : ''))
    : ['None. Every file was the same as the server\'s.']), '');
  return lines.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(report(readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))));
}
