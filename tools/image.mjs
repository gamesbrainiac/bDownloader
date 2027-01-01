#!/usr/bin/env node
// Checks that the inputs of docker/Dockerfile are fixed: images by digest, downloads by version and
// SHA-256, git by commit, npm packages by the lockfile. Ubuntu packages come from the signed Ubuntu
// archive and are not version-pinned (see the Dockerfile's header), so apt-get is not checked.
// Usage: node tools/image.mjs [repoRoot]   Exit 0 = clean, 1 = failures, 2 = cannot run.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIGEST = /@sha256:[0-9a-f]{64}$/;
const SHA256 = /^[0-9a-f]{64}$/;
// Commands that fetch something in a way this check cannot verify.
const UNCHECKABLE = /^(?:(?:pip3?|go|cargo|gem) install|npm (?:install|i)\b|npx\b|git clone|add-apt-repository|apt-key)/;

// Splits a Dockerfile into { line, text, body } instructions; `body` is a heredoc's or RUN's script.
function instructions(source) {
  const lines = source.split(/\r?\n/);
  const found = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(#|$)/.test(lines[i])) continue;
    const line = i + 1;
    let text = lines[i];
    while (text.endsWith('\\') && i + 1 < lines.length) text = text.slice(0, -1) + lines[++i];
    let body = text.replace(/^\s*RUN\s+(--\S+\s+)*/i, '');
    const heredoc = /<<-?\s*["']?(\w+)["']?/.exec(text);
    if (heredoc) {
      const collected = [];
      while (++i < lines.length && lines[i].trim() !== heredoc[1]) collected.push(lines[i]);
      body = collected.join('\n');
    }
    found.push({ line, text: text.trim(), body });
  }
  return found;
}

// The simple commands of a script, each from its first word.
const commands = (script) =>
  script
    .replace(/\\\n/g, ' ')
    .split(/\n|;|&&|\|\||\|/)
    .map((c) => c.trim().replace(/^(?:(?:then|do|else)\s+|\(\s*|[A-Za-z_]\w*="?[^\s"]*"?\s+)+/, ''));

function checkRun(script, fail) {
  const assigned = (name) => [...script.matchAll(new RegExp(`(?:^|\\s)${name}=([^\\s;]*)`, 'gm'))].map((m) => m[1]);
  const all = commands(script);
  const downloads = all.filter((c) => /^(curl|wget)\s/.test(c));
  if (downloads.length && !/^\s*set -[a-z]*e/m.test(script)) {
    fail('a download without "set -e": a bad checksum would not stop the build');
  }

  for (const command of downloads) {
    const url = /https?:\/\/[^\s"']+/.exec(command)?.[0];
    const file = /\s(?:-o|-O|--output)\s+["']?([^\s"']+)/.exec(command)?.[1];
    if (!url || !file) {
      fail(`download without a readable URL and output file: ${url ?? command}`);
      continue;
    }
    const versions = assigned('version');
    const versioned = /\$\{?version\}?/.test(url)
      ? versions.length > 0 && versions.every((v) => /^\d+(\.\d+)+$/.test(v))
      : /\d+\.\d+/.test(url);
    if (!versioned) fail(`download without an exact version: ${url}`);

    const check = script.split('\n').find((l) => l.includes(`  ${file}`) && /\|\s*sha256sum\s+(-c|--check)\b/.test(l));
    const sum = check && /echo\s+["']?(\$\{?(\w+)\}?|[0-9a-f]+)/.exec(check);
    const values = !sum ? [] : sum[2] ? assigned(sum[2]) : [sum[1]];
    if (!values.length || !values.every((v) => SHA256.test(v))) fail(`download without a SHA-256 checksum: ${url}`);
  }

  for (const command of all) {
    if (/^git (?:-C \S+ )?(fetch|pull)\b/.test(command)) {
      const commits = assigned('commit');
      const pinned =
        commits.length > 0 &&
        commits.every((c) => /^[0-9a-f]{40}$/.test(c)) &&
        command.includes('$commit') &&
        /rev-parse HEAD\)"?\s*=\s*"?\$commit/.test(script);
      if (!pinned) fail(`git download that is not fixed to a 40-character commit: ${command}`);
    }
    if (UNCHECKABLE.test(command)) fail(`download that cannot be checked: ${command}`);
  }
}

// Every package of an npm lockfile has an exact version and an integrity hash.
function checkLock(path, source, fail) {
  for (const [name, entry] of Object.entries(JSON.parse(source).packages ?? {})) {
    if (name === '' || entry.link) continue;
    if (!/^\d+\.\d+\.\d+/.test(entry.version ?? '')) fail(`${path}: ${name} has no exact version`);
    if (!/^sha(256|384|512)-/.test(entry.integrity ?? '')) fail(`${path}: ${name} has no integrity hash`);
  }
}

export function checkImage(root) {
  const failures = [];
  const stages = new Set();
  let images = 0;
  for (const { line, text, body } of instructions(readFileSync(join(root, 'docker', 'Dockerfile'), 'utf8'))) {
    const fail = (message) => failures.push(`docker/Dockerfile:${line}: ${message}`);
    const from = /^FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(text);
    if (from) {
      if (!stages.has(from[1])) {
        images++;
        if (!DIGEST.test(from[1])) fail(`image without a digest: ${from[1]}`);
      }
      if (from[2]) stages.add(from[2]);
    } else if (/^(COPY|ADD)\s/i.test(text)) {
      const other = /--from=(\S+)/.exec(text)?.[1];
      if (other && !stages.has(other) && !DIGEST.test(other)) fail(`image without a digest: ${other}`);
      if (/^ADD\s/i.test(text) && /\s(https?|git)[:@]/.test(text)) fail('ADD of a URL cannot be checked; use curl');
      for (const word of text.split(/\s+/)) {
        if (word.endsWith('package-lock.json')) checkLock(word, readFileSync(join(root, word), 'utf8'), fail);
      }
    } else if (/^RUN\s/i.test(text)) {
      checkRun(body, fail);
    }
  }
  if (!images) failures.push('docker/Dockerfile: no base image');
  return failures;
}

function main(argv) {
  const root = argv[0] ?? fileURLToPath(new URL('..', import.meta.url));
  let failures;
  try {
    failures = checkImage(root);
  } catch (error) {
    console.error(`image: cannot run: ${error.message}`);
    return 2;
  }
  for (const failure of failures) console.error(`FAIL ${failure}`);
  if (failures.length) return 1;
  console.log('image: docker/Dockerfile inputs are pinned');
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}
