#!/usr/bin/env node
// Refuses a release whose libcurl has a known serious security problem, and names it.
//
//   node tools/libcurl-check.mjs [--version X.Y.Z] [--data <vuln.pm>]
//
// --version  the libcurl to check (default: the pinned one, packaging/libcurl/pin.sh)
// --data     a copy of curl's list, for tests. Default: fetched now, with curl(1), from curl's own
//            website repository.
//
// The list is curl/curl-www's docs/vuln.pm, which curl.se's advisories are made from. It is read as
// text and never run. Serious is every severity except "low", so also one that we do not know. A
// problem only of the curl command-line tool is left out: we ship no tool. It does not cover AWS-LC.
//
// Exit: 0 no serious problem known, 1 refused, 2 refused because there is no usable list.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const SOURCE = 'https://raw.githubusercontent.com/curl/curl-www/master/docs/vuln.pm';
const VERSION = /^\d+\.\d+(\.\d+)?$/;

const compare = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

// Every entry of the list, or an error: a list that is cut off or has another shape says nothing.
function parse(text) {
  const lines = text.split('\n').map((line) => line.trim());
  const start = lines.indexOf('@vuln = (');
  const end = lines.indexOf(');', start + 1);
  if (start < 0 || end < 0) throw new Error('it is not a complete curl vulnerability list');
  const entries = lines.slice(start + 1, end).filter((line) => line && !line.startsWith('#'));
  if (!entries.length) throw new Error('it lists no problem at all');
  return entries.map((line) => {
    const fields = /^"([^"]*)",?$/.exec(line)?.[1].split('|') ?? [];
    const [, first, last, name, cve, , , , , , , part, severity] = fields;
    if (!VERSION.test(first) || !VERSION.test(last) || !name || !cve || !['lib', 'tool', 'both'].includes(part) || !severity) {
      throw new Error(`it has an entry that cannot be read: ${line.slice(0, 120)}`);
    }
    return { first, last, name, cve, part, severity };
  });
}

function read(path) {
  if (path) return readFileSync(path, 'utf8');
  const run = spawnSync('curl', ['-fsS', '--proto', '=https', '--retry', '3', '--max-time', '60', SOURCE], {
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  });
  if (run.status !== 0) throw new Error(`cannot fetch ${SOURCE}: ${run.error?.message ?? run.stderr.trim()}`);
  return run.stdout;
}

const pinned = () =>
  /^CURL_VERSION=(.+)$/m.exec(readFileSync(new URL('../packaging/libcurl/pin.sh', import.meta.url), 'utf8'))?.[1];

function main() {
  let version;
  let known;
  try {
    const { values } = parseArgs({ options: { version: { type: 'string' }, data: { type: 'string' } } });
    version = values.version ?? pinned();
    if (!VERSION.test(version ?? '')) throw new Error(`not a version: ${version}`);
    known = parse(read(values.data)).filter(
      (p) => p.part !== 'tool' && compare(p.first, version) <= 0 && compare(version, p.last) <= 0,
    );
  } catch (error) {
    console.error(`libcurl-check: release refused, no usable list of known problems: ${error.message}`);
    return 2;
  }
  const describe = (p) => `${p.cve} (${p.severity}): ${p.name}, in ${p.first} to ${p.last}`;
  const serious = known.filter((p) => p.severity !== 'low');
  for (const p of known.filter((p) => p.severity === 'low')) console.log(`libcurl-check: note: ${describe(p)}`);
  if (serious.length) {
    console.error(`libcurl-check: release refused, libcurl ${version} has known serious problems:`);
    for (const p of serious) console.error(`  ${describe(p)}`);
    return 1;
  }
  console.log(`libcurl-check: libcurl ${version} has no known serious problem`);
  return 0;
}

process.exitCode = main();
