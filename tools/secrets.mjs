// Secret scan without dependencies, so that the hooks work without gitleaks.
//   node tools/secrets.mjs         scans the staged content, read from the index
//   node tools/secrets.mjs --all   scans the whole tree
// Prints `file:line: rule`, never the secret. Exit: 0 clean, 1 findings, 2 could not scan.
import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { basename, join } from 'node:path';

const RULES = [
  { name: 'typesafe-api-key', re: /apikey_[0-9a-f]{36}_[0-9a-f]{64}/gi },
  { name: 'github-token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/g },
  { name: 'aws-access-key-id', re: /\b(?:AKIA|ASIA)[A-Z2-7]{16}\b/g },
  // A header alone is documentation; a block has key material soon after it.
  {
    name: 'private-key',
    re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----(?=[\s\S]{0,300}?[A-Za-z0-9+/]{40})/g,
  },
];

const ALLOW = /secret-scan: allow\b[\s:—-]*[A-Za-z]{3,}/;
const QUOTED = /(?:token|secret|password)[\w-]*["']?\s*[:=]\s*(["'`])([^"'`\s]{16,})\1/gi;
const ENV_LINE = /^\s*(?:export\s+)?\w*(?:token|secret|password)\w*=([^\s"'`#]{16,})\s*(?:#|$)/i;

/** Long and random enough to be a real value, not a placeholder or a name. */
function looksRandom(value) {
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value) || /^[$<{]|\.\.\./.test(value)) return false;
  const counts = new Map();
  for (const c of value) counts.set(c, (counts.get(c) ?? 0) + 1);
  let entropy = 0;
  for (const n of counts.values()) entropy -= (n / value.length) * Math.log2(n / value.length);
  return entropy >= 3;
}

function scan(path, text) {
  const found = [];
  for (const { name, re } of RULES) {
    for (const match of text.matchAll(re)) {
      found.push({ line: text.slice(0, match.index).split('\n').length, name });
    }
  }
  const isEnv = /(^|\.)env(\.|$)/.test(basename(path));
  text.split('\n').forEach((line, i) => {
    const values = [...line.matchAll(QUOTED)].map((m) => m[2]);
    const env = isEnv && ENV_LINE.exec(line);
    if (env) values.push(env[1]);
    if (values.some(looksRandom) && !ALLOW.test(line)) found.push({ line: i + 1, name: 'generic-secret' });
  });
  return found.sort((a, b) => a.line - b.line).map((f) => `${path}:${f.line}: ${f.name}`);
}

const git = (...args) =>
  execFileSync('git', args, { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] });
const names = (buffer) => buffer.toString('utf8').split('\0').filter(Boolean);

function* staged() {
  const top = git('rev-parse', '--show-toplevel').toString().trim();
  process.chdir(top);
  for (const path of names(git('diff', '--cached', '--name-only', '--no-renames', '--diff-filter=AMT', '-z'))) {
    const [mode, id] = git('ls-files', '--stage', '-z', '--', `:(literal)${path}`).toString().split(' ');
    if (mode !== '160000') yield [path, git('cat-file', 'blob', id).toString('utf8')];
  }
}

const SKIP = new Set(['.git', '.blood', '.haemo', 'node_modules']);

function* walk(dir) {
  for (const entry of readdirSync(dir || '.', { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

/** Tracked and untracked files that Git does not ignore; every file when there is no repository. */
function treePaths() {
  try {
    return names(git('ls-files', '-z', '--cached', '--others', '--exclude-standard'));
  } catch {
    return [...walk('')];
  }
}

function* tree() {
  for (const path of treePaths()) {
    let stat;
    try {
      stat = lstatSync(path);
    } catch (error) {
      if (error.code === 'ENOENT') continue; // deleted, but still in the index
      throw error;
    }
    if (stat.isSymbolicLink()) yield [path, readlinkSync(path)];
    else if (stat.isFile()) yield [path, readFileSync(path, 'utf8')];
  }
}

try {
  const args = process.argv.slice(2);
  if (args.some((a) => a !== '--all')) throw new Error('usage: secrets.mjs [--all]');
  const findings = [];
  for (const [path, text] of args.length ? tree() : staged()) findings.push(...scan(path, text));
  if (findings.length) {
    console.error(findings.join('\n'));
    console.error(`secret scan: ${findings.length} finding(s). Remove the secret, and revoke it if it was ever shared.`);
    process.exitCode = 1;
  }
} catch (error) {
  console.error(`secret scan failed: ${error.message}`);
  process.exitCode = 2;
}
