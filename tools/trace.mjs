#!/usr/bin/env node
// Traceability: every spec scenario has exactly one test with the same name and capability.
// Usage: node tools/trace.mjs [--strict <change>]... [--verbose] [--root <dir>]
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';

const USAGE = 'usage: trace.mjs [--strict <change>]... [--verbose] [--root <dir>]';

function usage(message) {
  console.error(`trace: ${message}\n${USAGE}`);
  process.exit(2);
}

let options;
try {
  ({ values: options } = parseArgs({
    options: {
      strict: { type: 'string', multiple: true, default: [] },
      verbose: { type: 'boolean', default: false },
      root: { type: 'string', default: '.' },
    },
  }));
} catch (error) {
  usage(error.message);
}

const root = options.root;
const isDir = (path) => existsSync(path) && statSync(path).isDirectory();
const list = (dir) => (isDir(dir) ? readdirSync(dir).sort() : []);
const walk = (dir) =>
  list(dir).flatMap((name) => (isDir(join(dir, name)) ? walk(join(dir, name)) : [join(dir, name)]));
const linesOf = (path) => readFileSync(path, 'utf8').split(/\r?\n/);
const at = (path, line) => `${relative(root, path)}:${line}`;
const key = (capability, name) => JSON.stringify([capability, name]);

if (!isDir(root)) usage(`no such directory: ${root}`);
const changesDir = join(root, 'openspec', 'changes');
const changes = list(changesDir).filter((name) => name !== 'archive' && isDir(join(changesDir, name)));
for (const name of options.strict) {
  if (!changes.includes(name)) usage(`no active change named "${name}"`);
}

const failures = [];

// Returns the requirements and scenarios of one spec file, each with its delta section.
function parseSpec(path) {
  const requirements = [];
  const scenarios = [];
  let section = 'ADDED';
  let requirement = '';
  let fenced = false;
  linesOf(path).forEach((text, index) => {
    if (/^\s*(```|~~~)/.test(text)) fenced = !fenced;
    if (fenced) return;
    let match;
    if ((match = /^##\s+(ADDED|MODIFIED|REMOVED|RENAMED)\s+Requirements/.exec(text))) {
      section = match[1];
      requirement = '';
    } else if ((match = /^###\s+Requirement:\s*(.*\S)/.exec(text))) {
      requirement = match[1];
      requirements.push({ section, requirement });
    } else if ((match = /^####\s+Scenario:\s*(.*\S)/.exec(text))) {
      scenarios.push({ section, requirement, name: match[1], place: at(path, index + 1) });
    }
  });
  return { requirements, scenarios };
}

const specFiles = (dir) =>
  list(dir)
    .map((capability) => ({ capability, path: join(dir, capability, 'spec.md') }))
    .filter(({ path }) => existsSync(path));

// key -> { capability, name, requirement, place, main, changes }
const scenarios = new Map();
const retired = new Set(); // keys of main scenarios that a strict change takes away

function define(capability, found, change) {
  const id = key(capability, found.name);
  const existing = scenarios.get(id);
  if (!existing) {
    const { name, requirement, place } = found;
    const first = { capability, name, requirement, place, main: !change, changes: [] };
    if (change) first.changes.push(change);
    scenarios.set(id, first);
    return;
  }
  // A MODIFIED requirement repeats the scenarios it keeps; that is not a second scenario.
  const restated =
    found.section === 'MODIFIED' &&
    existing.requirement === found.requirement &&
    !existing.changes.includes(change);
  if (restated) existing.changes.push(change);
  else failures.push(`${found.place}: duplicate scenario ${capability}: ${found.name} (also at ${existing.place})`);
}

for (const { capability, path } of specFiles(join(root, 'openspec', 'specs'))) {
  for (const found of parseSpec(path).scenarios) define(capability, found);
}
for (const change of changes) {
  for (const { capability, path } of specFiles(join(changesDir, change, 'specs'))) {
    const spec = parseSpec(path);
    for (const found of spec.scenarios) {
      if (found.section !== 'REMOVED') define(capability, found, change);
    }
    if (!options.strict.includes(change)) continue;
    // Until a change is strict, the main spec still binds in full.
    for (const { section, requirement } of spec.requirements) {
      if (section !== 'MODIFIED' && section !== 'REMOVED') continue;
      const kept = new Set(
        spec.scenarios
          .filter((s) => s.section === 'MODIFIED' && s.requirement === requirement)
          .map((s) => s.name),
      );
      for (const [id, scenario] of scenarios) {
        const dropped = section === 'REMOVED' || !kept.has(scenario.name);
        if (scenario.main && scenario.capability === capability && scenario.requirement === requirement && dropped) {
          retired.add(id);
        }
      }
    }
  }
}
for (const id of retired) scenarios.delete(id);

const capabilities = new Set([...scenarios.values()].map((s) => s.capability));
const tests = new Map(); // key -> place of the first test
const run = new Set(); // keys of tests that are not skipped

function addTest(capability, name, place, runs) {
  const id = key(capability, name);
  if (tests.has(id)) {
    failures.push(`${place}: duplicate test ${capability}: ${name} (also at ${tests.get(id)})`);
    return;
  }
  tests.set(id, place);
  if (runs) run.add(id);
  if (!scenarios.has(id)) failures.push(`${place}: test without a scenario ${capability}: ${name}`);
}

for (const path of walk(join(root, 'features')).filter((p) => p.endsWith('.feature'))) {
  let tags = []; // since the last Feature, Rule or Scenario
  let featureIdle = false;
  let ruleIdle = false;
  let capability;
  let docString;
  // haemo does not run scenarios with these tags, so they test nothing.
  const idle = () => tags.some((tag) => tag === 'skip' || tag === 'wip');
  linesOf(path).forEach((raw, index) => {
    const text = raw.trim();
    if (docString) {
      if (text.startsWith(docString)) docString = undefined;
      return;
    }
    let match;
    if ((match = /^("""|```)/.exec(text))) {
      docString = match[1];
    } else if (text.startsWith('@')) {
      tags.push(...text.replace(/\s#.*$/, '').split(/\s+/).map((tag) => tag.slice(1)));
    } else if (/^Feature:/.test(text)) {
      capability = tags.find((tag) => capabilities.has(tag)) ?? tags[0] ?? '(untagged)';
      featureIdle = idle();
      tags = [];
    } else if (/^Rule:/.test(text)) {
      ruleIdle = idle();
      tags = [];
    } else if (/^Examples:|^Scenarios:/.test(text)) {
      tags = [];
    } else if ((match = /^(?:Scenario Outline|Scenario Template|Scenario|Example):\s*(.*)$/.exec(text))) {
      const runs = !featureIdle && !ruleIdle && !idle();
      addTest(capability ?? '(untagged)', match[1].trim(), at(path, index + 1), runs);
      tags = [];
    }
  });
}

// Only calls that start a line count. Skipped and todo tests do not, in either form: they check nothing.
const NODE_TEST = /^[ \t]*(?:await\s+)?(?:test|it)(?:\.only)?\(\s*(['"`])\[([a-z0-9-]+)\]\s+((?:\\.|(?!\1)[^\\\n])*)\1/gm;
// tools/website holds the browser tests, which scripts/website-test runs, and docker/tutorial a test that
// scripts/side-test runs.
const nodeTests = ['tools/tests', 'tools/website', 'docker/tutorial'].flatMap((name) => {
  const dir = join(root, name);
  return list(dir).filter((file) => file.endsWith('.test.mjs')).map((file) => join(dir, file));
});
for (const path of nodeTests) {
  const source = readFileSync(path, 'utf8');
  for (const match of source.matchAll(NODE_TEST)) {
    const rest = source.slice(match.index + match[0].length);
    const runs = !/^\s*,\s*\{[^}]*\b(?:skip|todo)\b/.test(rest);
    const line = source.slice(0, match.index).split('\n').length;
    addTest(match[2], match[3].replace(/\\(.)/g, '$1').trim(), at(path, line), runs);
  }
}

const pending = new Map(); // change -> untested scenarios
for (const [id, scenario] of scenarios) {
  if (run.has(id)) continue;
  const { capability, name, place, main } = scenario;
  if (main || scenario.changes.some((change) => options.strict.includes(change))) {
    failures.push(`${place}: untested scenario ${capability}: ${name}`);
  } else {
    for (const change of scenario.changes) {
      if (!pending.has(change)) pending.set(change, []);
      pending.get(change).push(`${place}: ${capability}: ${name}`);
    }
  }
}

for (const [change, untested] of [...pending].sort()) {
  console.log(`pending ${change}: ${untested.length} untested`);
  if (options.verbose) for (const line of untested) console.log(`  ${line}`);
}
for (const failure of failures) console.error(failure);
const tested = [...scenarios.keys()].filter((id) => run.has(id)).length;
const summary = `trace: ${tested} of ${scenarios.size} scenarios tested`;
if (failures.length) {
  console.error(`${summary}, ${failures.length} failure(s)`);
  process.exitCode = 1;
} else {
  console.log(summary);
}
