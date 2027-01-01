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

// The values of a YAML list, written inline (`[a, b]`) or as `- a` lines.
function listOf(entry) {
  if (!entry) {
    return [];
  }
  const values = entry.inline
    ? entry.inline.replace(/^\[|\]$/g, '').split(',')
    : entry.lines.map((l) => l.trim().replace(/^-\s*/, ''));
  return values.map((v) => v.trim().replace(/^["']|["']$/g, '')).filter((v) => v !== '');
}

// The one push to a branch that is allowed: `main`, and only when the website changed.
const WEBSITE_FILE = 'pages.yml';
const WEBSITE_PATHS = ['site/**', '.github/workflows/pages.yml'];

function isWebsitePush(file, push) {
  const branches = listOf(push.branches);
  const paths = listOf(push.paths);
  return (
    file === WEBSITE_FILE &&
    Object.keys(push).every((k) => k === 'branches' || k === 'paths') &&
    branches.length === 1 &&
    branches[0] === 'main' &&
    paths.includes('site/**') &&
    paths.every((p) => WEBSITE_PATHS.includes(p))
  );
}

// Checks the triggers. A push to a branch starts nothing except the website; else only tags push.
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
    if (isWebsitePush(file, push)) {
      return failures;
    }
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

// Every job of a workflow, as its settings.
function jobsOf(sections) {
  return Object.entries(children(sections.jobs?.lines ?? [])).map(([name, job]) => [name, children(job.lines)]);
}

function permissionsAre(sections, wanted) {
  const perms = children(sections.permissions?.lines ?? []);
  return (
    Object.keys(perms).length === Object.keys(wanted).length &&
    Object.entries(wanted).every(([k, v]) => perms[k]?.inline === v)
  );
}

// The checks shared by the workflows that build installers and publish the website.
function checkJobs(file, sections) {
  const failures = [];
  for (const [name, job] of jobsOf(sections)) {
    if (!('timeout-minutes' in job)) {
      failures.push(`${file}: job ${name} has no timeout-minutes`);
    }
    if ('permissions' in job) {
      failures.push(`${file}: job ${name} sets its own permissions`);
    }
  }
  return failures;
}

function checkTriggers(file, sections, wanted) {
  const triggers = children(sections.on?.lines ?? []);
  const failures = Object.keys(triggers)
    .filter((k) => !wanted.includes(k))
    .map((k) => `${file}: unexpected trigger ${k}`);
  for (const k of wanted) {
    if (!(k in triggers)) {
      failures.push(`${file}: no ${k} trigger`);
    }
  }
  return failures;
}

// installers.yml: release tags and manual runs only, read-only, and nothing is published.
export function checkInstallers(file, text) {
  const sections = topLevel(text);
  const failures = [
    ...checkTriggers(file, sections, ['push', 'workflow_dispatch']),
    ...checkJobs(file, sections),
  ];
  const push = children(children(sections.on?.lines ?? []).push?.lines ?? []);
  const tags = listOf(push.tags);
  if (Object.keys(push).join() !== 'tags' || tags.length !== 1 || tags[0] !== 'v*') {
    failures.push(`${file}: push must be limited to tags v*`);
  }
  if (!permissionsAre(sections, { contents: 'read' })) {
    failures.push(`${file}: permissions must be exactly contents: read`);
  }
  const lines = text.split('\n').map(stripComment);
  const body = lines.join('\n');
  if (/\bgh\s+(release|api)\b|\bgit\s+push\b|uses:\s*\S*(release|deploy|publish)/i.test(body)) {
    failures.push(`${file}: a step would publish, which only the owner does`);
  }
  for (const line of lines.filter((l) => /\bsecrets\b/.test(l))) {
    // Only the optional macOS signing secrets, and only when a tag was pushed.
    if (!/\$\{\{\s*github\.event_name == 'push' && secrets\.MACOS_[A-Z0-9_]+ \|\| ''\s*\}\}/.test(line)) {
      failures.push(`${file}: secret used other than a macOS one only on a tag: ${line.trim()}`);
    }
  }
  const uploads = usesLines(text).filter((u) => u.value.startsWith('actions/upload-artifact@')).length;
  const retentions = lines.filter((l) => /^\s*retention-days:\s*([1-9]|1[0-4])\s*$/.test(l)).length;
  if (uploads === 0 || retentions !== uploads) {
    failures.push(`${file}: every artifact upload needs retention-days of at most 14`);
  }
  const checkouts = usesLines(text).filter((u) => u.value.startsWith('actions/checkout@')).length;
  if (lines.filter((l) => /^\s*persist-credentials:\s*false\s*$/.test(l)).length !== checkouts) {
    failures.push(`${file}: checkout must set persist-credentials: false`);
  }
  return failures;
}

// pages.yml: publishes site/ with the Pages actions, one deployment at a time.
export function checkPages(file, text) {
  const sections = topLevel(text);
  const failures = [
    ...checkTriggers(file, sections, ['push', 'workflow_dispatch']),
    ...checkJobs(file, sections),
  ];
  if (!permissionsAre(sections, { contents: 'read', pages: 'write', 'id-token': 'write' })) {
    failures.push(`${file}: permissions must be exactly contents: read, pages: write, id-token: write`);
  }
  const concurrency = children(sections.concurrency?.lines ?? []);
  if (!concurrency.group || concurrency['cancel-in-progress']?.inline !== 'false') {
    failures.push(`${file}: concurrency must allow one deployment at a time and not cancel it`);
  }
  if (!/^\s*path:\s*site\/?\s*$/m.test(text)) {
    failures.push(`${file}: the upload must be path: site`);
  }
  if (!usesLines(text).some((u) => u.value.startsWith('actions/deploy-pages@'))) {
    failures.push(`${file}: no step uses actions/deploy-pages`);
  }
  return failures;
}

// windows-trial.yml and macos-trial.yml: a trial that a person starts. It reads the repository, publishes nothing, has
// no secrets, and ends within the hour.
// benchmark.yml has the same rules, and more time.
const TRIALS = {
  'windows-trial.yml': { runner: 'windows-2025', maxMinutes: 60, maxDays: 5 },
  'macos-trial.yml': { runner: 'macos-15', maxMinutes: 80, maxDays: 5 },
  'benchmark.yml': { runner: 'ubuntu-24.04', maxMinutes: 350, maxDays: 14 },
};

export function checkTrial(file, text) {
  const { runner, maxMinutes, maxDays } = TRIALS[file];
  const sections = topLevel(text);
  const failures = [...checkTriggers(file, sections, ['workflow_dispatch']), ...checkJobs(file, sections)];
  if (!permissionsAre(sections, { contents: 'read' })) {
    failures.push(`${file}: permissions must be exactly contents: read`);
  }
  const jobs = jobsOf(sections);
  if (jobs.length !== 1) {
    failures.push(`${file}: expected one job, found ${jobs.length}`);
  }
  for (const [name, job] of jobs) {
    const minutes = job['timeout-minutes']?.inline ?? '';
    if (!/^[1-9]\d*$/.test(minutes) || Number(minutes) > maxMinutes) {
      failures.push(`${file}: job ${name} needs a time limit of at most ${maxMinutes} minutes`);
    }
    if (job['runs-on']?.inline !== runner) {
      failures.push(`${file}: job ${name} must run on ${runner}`);
    }
    if ('strategy' in job) {
      failures.push(`${file}: job ${name} has a matrix, so it could start more than one run`);
    }
  }
  const lines = text.split('\n').map(stripComment);
  const body = lines.join('\n');
  if (/\bsecrets\b|\bGITHUB_TOKEN\b|\bgithub\s*(\.\s*token\b|\[)|\btoJSON\s*\(/i.test(body)) {
    failures.push(`${file}: uses a secret, which the trial must not have`);
  }
  if (/\bgh\s+(release|api)\b|\bgit\s+push\b|uses:\s*\S*(release|deploy|publish)/i.test(body)) {
    failures.push(`${file}: a step would publish, which only the owner does`);
  }
  const uses = usesLines(text).map((u) => u.value);
  const uploads = uses.filter((u) => u.startsWith('actions/upload-artifact@')).length;
  const days = lines.map((l) => /^\s*retention-days:\s*(\d+)\s*$/.exec(l)?.[1]).filter((d) => d >= 1 && d <= maxDays);
  if (uploads === 0 || days.length !== uploads) {
    failures.push(`${file}: every artifact upload needs retention-days of at most ${maxDays}`);
  }
  const checkouts = uses.filter((u) => u.startsWith('actions/checkout@')).length;
  if (lines.filter((l) => /^\s*persist-credentials:\s*false\s*$/.test(l)).length !== checkouts) {
    failures.push(`${file}: checkout must set persist-credentials: false`);
  }
  return failures;
}

// jdownloader-formats.yml: a person starts it. Its log is public and is all that it gives out: it
// reads the repository, uploads and publishes nothing, has no secrets, and ends within 20 minutes.
const FORMATS_FILE = 'jdownloader-formats.yml';
const FORMATS_MINUTES = 20;

export function checkJdownloaderFormats(file, text) {
  const sections = topLevel(text);
  const failures = [...checkTriggers(file, sections, ['workflow_dispatch']), ...checkJobs(file, sections)];
  if (!permissionsAre(sections, { contents: 'read' })) {
    failures.push(`${file}: permissions must be exactly contents: read`);
  }
  const jobs = jobsOf(sections);
  if (jobs.length !== 1) {
    failures.push(`${file}: expected one job, found ${jobs.length}`);
  }
  for (const [name, job] of jobs) {
    const minutes = job['timeout-minutes']?.inline ?? '';
    if (!/^[1-9]\d*$/.test(minutes) || Number(minutes) > FORMATS_MINUTES) {
      failures.push(`${file}: job ${name} needs a time limit of at most ${FORMATS_MINUTES} minutes`);
    }
    if (!/^ubuntu-\d/.test(job['runs-on']?.inline ?? '')) {
      failures.push(`${file}: job ${name} must run on ubuntu`);
    }
    if ('strategy' in job) {
      failures.push(`${file}: job ${name} has a matrix, so it could start more than one run`);
    }
  }
  const lines = text.split('\n').map(stripComment);
  const body = lines.join('\n');
  if (/\bsecrets\b|\bGITHUB_TOKEN\b|\bgithub\s*(\.\s*token\b|\[)|\btoJSON\s*\(/i.test(body)) {
    failures.push(`${file}: uses a secret, which this run must not have`);
  }
  if (/\bgh\s+(release|api)\b|\bgit\s+push\b|uses:\s*\S*(release|deploy|publish|upload)/i.test(body)) {
    failures.push(`${file}: a step would publish or upload, and only the log may leave`);
  }
  const checkouts = usesLines(text).filter((u) => u.value.startsWith('actions/checkout@')).length;
  if (lines.filter((l) => /^\s*persist-credentials:\s*false\s*$/.test(l)).length !== checkouts) {
    failures.push(`${file}: checkout must set persist-credentials: false`);
  }
  return failures;
}

// The trial brings no action, and no version of one, that the other workflows do not already use.
export function checkKnownActions(file, text, others) {
  const known = new Set(others.flatMap((other) => usesLines(other).map((u) => u.value)));
  return usesLines(text)
    .filter((u) => !known.has(u.value))
    .map((u) => `${file}:${u.line}: ${u.value} is not used in another workflow`);
}

const REQUIRED = ['verify.yml', 'macos.yml', 'installers.yml', WEBSITE_FILE];
const ALLOWED = [...REQUIRED, ...Object.keys(TRIALS), FORMATS_FILE];

export function checkWorkflowFile(name, text) {
  const failures = [
    ...(ALLOWED.includes(name) ? [] : [`${name}: not in the list of workflows in tools/workflows.mjs`]),
    ...checkBranchPush(name, text),
    ...checkPinned(name, text),
  ];
  if (name === 'verify.yml') {
    failures.push(...checkConcurrency(name, text), ...checkVerify(name, text));
  }
  if (name === 'macos.yml') {
    failures.push(...checkMacos(name, text));
  }
  if (name === 'installers.yml') {
    failures.push(...checkInstallers(name, text));
  }
  if (name === WEBSITE_FILE) {
    failures.push(...checkPages(name, text));
  }
  if (name in TRIALS) {
    failures.push(...checkTrial(name, text));
  }
  if (name === FORMATS_FILE) {
    failures.push(...checkJdownloaderFormats(name, text));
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
  const texts = new Map(files.map((file) => [file, readFileSync(join(dir, file), 'utf8')]));
  const failures = [];
  for (const [file, text] of texts) {
    failures.push(...checkWorkflowFile(file, text));
  }
  for (const trial of Object.keys(TRIALS).filter((file) => texts.has(file))) {
    const others = files.filter((file) => !(file in TRIALS)).map((file) => texts.get(file));
    failures.push(...checkKnownActions(trial, texts.get(trial), others));
  }
  for (const required of REQUIRED) {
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
