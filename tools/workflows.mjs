#!/usr/bin/env node
// Checks the GitHub workflow files against the "Sparing CI" requirement.
// Plain text parsing, no YAML library: the files use a small, fixed subset of YAML.
// Usage: node tools/workflows.mjs [repoRoot]   Exit 0 = clean, 1 = failures, 2 = cannot run.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const PINNED = /^[0-9a-f]{40}$/;

// Removes a trailing comment. A comment starts at a `#` that follows whitespace or the line start.
function stripComment(line) {
  const m = /(^|\s)#/.exec(line);
  return m ? line.slice(0, m.index) : line;
}

function indentOf(line) {
  return line.length - line.trimStart().length;
}

// Splits the text into top-level sections: `key:` at column 0, with the lines under it.
export function topLevel(text) {
  const sections = {};
  let current = null;
  for (const raw of text.split('\n')) {
    const line = stripComment(raw).replace(/\s+$/, '');
    if (line.trim() === '' || line.trim().startsWith('#')) {
      continue;
    }
    const m = /^([A-Za-z_"'][\w"'-]*):(.*)$/.exec(line);
    if (m && !line.startsWith(' ')) {
      current = m[1].replace(/["']/g, '');
      sections[current] = { inline: m[2].trim(), lines: [] };
      continue;
    }
    if (current !== null) {
      sections[current].lines.push(line);
    }
  }
  return sections;
}

// Splits the lines under a key into the keys at the first indentation level they use.
export function children(lines) {
  const indents = lines.filter((l) => l.trim() !== '').map(indentOf);
  if (indents.length === 0) {
    return {};
  }
  const level = Math.min(...indents);
  const result = {};
  let current = null;
  for (const line of lines) {
    if (line.trim() === '') {
      continue;
    }
    const ind = indentOf(line);
    const body = line.trim();
    if (ind === level) {
      const m = /^-?\s*([A-Za-z_"'][\w"'.-]*)\s*:(.*)$/.exec(body);
      if (m) {
        current = m[1].replace(/["']/g, '');
        result[current] = { inline: m[2].trim(), lines: [] };
      } else {
        current = null;
      }
      continue;
    }
    if (current !== null && ind > level) {
      result[current].lines.push(line);
    }
  }
  return result;
}

// Every `uses:` value in the file, with the line it is on.
export function usesLines(text) {
  const found = [];
  text.split('\n').forEach((raw, i) => {
    const line = stripComment(raw);
    const m = /^\s*(?:-\s+)?uses:\s*(\S+)\s*$/.exec(line);
    if (m) {
      found.push({ value: m[1].replace(/["']/g, ''), line: i + 1 });
    }
  });
  return found;
}

// Checks that every action is pinned to a 40-character commit. Local and docker references are exempt.
export function checkPinned(file, text) {
  const failures = [];
  for (const { value, line } of usesLines(text)) {
    if (value.startsWith('./') || value.startsWith('docker://')) {
      continue;
    }
    const at = value.lastIndexOf('@');
    const ref = at === -1 ? '' : value.slice(at + 1);
    if (!PINNED.test(ref)) {
      failures.push(`${file}:${line}: Pinned actions: ${value} is not pinned to a 40-character commit`);
    }
  }
  return failures;
}

// Checks the triggers. A push to a branch must start nothing; only tags may trigger on push.
export function checkBranchPush(file, text) {
  const failures = [];
  const sections = topLevel(text);
  const on = sections.on;
  if (!on) {
    return [`${file}: Branch push: no on: triggers`];
  }
  if (on.inline) {
    if (/\bpush\b/.test(on.inline)) {
      failures.push(`${file}: Branch push: inline on: lists push, which runs on every branch`);
    }
    return failures;
  }
  const triggers = children(on.lines);
  if ('push' in triggers) {
    const push = children(triggers.push.lines);
    if ('branches' in push || 'branches-ignore' in push) {
      failures.push(`${file}: Branch push: push has branch filters, so a branch push starts a run`);
    }
    if (!('tags' in push)) {
      failures.push(`${file}: Branch push: push has no tags filter, so a push to a branch starts a run`);
    }
  }
  return failures;
}

// Superseded run: a newer commit on a pull request cancels the older run.
export function checkConcurrency(file, text) {
  const sections = topLevel(text);
  const c = sections.concurrency;
  if (!c) {
    return [`${file}: Superseded run: no concurrency: block`];
  }
  const settings = children(c.lines);
  if (!settings.group) {
    return [`${file}: Superseded run: concurrency has no group`];
  }
  if (!/^true$/.test(settings['cancel-in-progress']?.inline ?? '')) {
    return [`${file}: Superseded run: concurrency does not set cancel-in-progress: true`];
  }
  return [];
}

// verify.yml: pull requests to main only, docs-only changes skipped, one Linux job running the
// verify script in Docker, read-only token, no secrets, timeouts and no persisted credentials.
export function checkVerify(file, text) {
  const failures = [];
  const sections = topLevel(text);
  const triggers = children(sections.on?.lines ?? []);
  const pr = children(triggers.pull_request?.lines ?? []);
  const branches = (triggers.pull_request?.lines ?? []).join('\n');
  if (!('pull_request' in triggers)) {
    failures.push(`${file}: no pull_request trigger`);
  } else if (!/branches:\s*\[?\s*main\s*\]?/.test(branches) && !/^\s*-\s*main\s*$/m.test(branches)) {
    failures.push(`${file}: pull_request is not limited to main`);
  }
  if (!('paths-ignore' in pr)) {
    failures.push(`${file}: pull_request has no paths-ignore for docs-only changes`);
  }
  if (!sections.concurrency) {
    failures.push(`${file}: no concurrency block`);
  }
  const perms = children(sections.permissions?.lines ?? []);
  if (perms.contents?.inline !== 'read' || Object.keys(perms).length !== 1) {
    failures.push(`${file}: permissions must be exactly contents: read`);
  }
  const jobs = children(sections.jobs?.lines ?? []);
  const jobNames = Object.keys(jobs);
  if (jobNames.length !== 1) {
    failures.push(`${file}: expected one job, found ${jobNames.length}`);
  }
  for (const name of jobNames) {
    const job = children(jobs[name].lines);
    if (!('timeout-minutes' in job)) {
      failures.push(`${file}: job ${name} has no timeout-minutes`);
    }
    if (!/\bubuntu-/.test(job['runs-on']?.inline ?? '')) {
      failures.push(`${file}: job ${name} does not run on Linux`);
    }
  }
  const body = text;
  if (!/run:\s*\.\/scripts\/verify --docker\b/.test(body)) {
    failures.push(`${file}: no step runs ./scripts/verify --docker`);
  }
  if (!/persist-credentials:\s*false\b/.test(body)) {
    failures.push(`${file}: checkout must set persist-credentials: false`);
  }
  if (/\bsecrets\./.test(body)) {
    failures.push(`${file}: uses secrets, which verify.yml must not need`);
  }
  return failures;
}

// macos.yml: release tags and manual runs only, and the plain verify script.
export function checkMacos(file, text) {
  const failures = [];
  const sections = topLevel(text);
  const triggers = children(sections.on?.lines ?? []);
  if (!('workflow_dispatch' in triggers)) {
    failures.push(`${file}: no workflow_dispatch trigger`);
  }
  if (!('push' in triggers) || !/v\*/.test(triggers.push.lines.join('\n'))) {
    failures.push(`${file}: push must be limited to tags v*`);
  }
  for (const key of Object.keys(triggers)) {
    if (!['push', 'workflow_dispatch'].includes(key)) {
      failures.push(`${file}: unexpected trigger ${key}`);
    }
  }
  if (!/run:\s*\.\/scripts\/verify\s*$/m.test(text)) {
    failures.push(`${file}: no step runs ./scripts/verify`);
  }
  return failures;
}

export function checkWorkflowFile(name, text) {
  const failures = [
    ...checkBranchPush(name, text),
    ...checkPinned(name, text),
  ];
  if (name === 'verify.yml') {
    failures.push(...checkConcurrency(name, text), ...checkVerify(name, text));
  }
  if (name === 'macos.yml') {
    failures.push(...checkMacos(name, text));
  }
  return failures;
}

export function checkWorkflows(root) {
  const dir = join(root, '.github', 'workflows');
  if (!existsSync(dir)) {
    return { checked: [], failures: [`no workflows in ${join(root, '.github', 'workflows')}`] };
  }
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))
    .sort();
  const failures = [];
  for (const file of files) {
    failures.push(...checkWorkflowFile(file, readFileSync(join(dir, file), 'utf8')));
  }
  for (const required of ['verify.yml', 'macos.yml']) {
    if (!files.includes(required)) {
      failures.push(`${required} is missing`);
    }
  }
  return { checked: files, failures };
}

function main(argv) {
  const here = dirname(fileURLToPath(import.meta.url));
  const root = argv[0] ?? join(here, '..');
  const result = checkWorkflows(root);
  for (const file of result.checked) {
    console.log(`checked .github/workflows/${file}`);
  }
  if (result.failures.length > 0) {
    for (const failure of result.failures) {
      console.error(`FAIL ${failure}`);
    }
    console.error(`workflows: ${result.failures.length} failure(s)`);
    return 1;
  }
  console.log(`workflows: ${result.checked.length} file(s) pass`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}
