#!/usr/bin/env node
// Makes the workspaces of docs/findings/windows/trial.ps1 on this machine and runs `blood check` in each, so that a
// package that one of them lacks is found here and not on the Windows runner. Both read
// docs/findings/windows/workspaces.json. What only Windows has, such as its C compiler, is not tried.
//
//   node tools/windows-trial.mjs [NAME..]
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const trial = join(root, 'docs/findings/windows');

/** The repository's workspace without some of its members. */
export function without(text, members) {
  return members.reduce((left, member) => {
    const line = `        "${member}"\n`;
    if (!left.includes(line)) throw new Error(`workspace.blood has no member "${member}"`);
    return left.replace(line, '');
  }, text);
}

function copy(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true });
}

function make(name, { packages, folders, without: dropped }, folder) {
  const workspace = readFileSync(join(root, 'workspace.blood'), 'utf8');
  const version = /toolchain: "([^"]+)"/.exec(workspace)[1];
  if (folders) {
    for (const path of folders) copy(join(root, path), join(folder, path));
    writeFileSync(join(folder, 'workspace.blood'), without(workspace, dropped));
  } else if (packages) {
    copy(join(trial, name), join(folder, 'trial'));
    for (const path of packages) copy(join(root, 'pkg', path), join(folder, 'pkg', path));
    writeFileSync(join(folder, 'workspace.blood'), `Workspace { toolchain: "${version}", members: ["trial", "pkg/*"] }\n`);
  } else {
    copy(join(trial, name), folder);
    return;
  }
  cpSync(join(root, 'package.lock'), join(folder, 'package.lock'));
}

function blood(folder, ...args) {
  const run = spawnSync('blood', args, { cwd: folder, encoding: 'utf8' });
  if (run.status === 0) return true;
  console.error(`${run.error?.message ?? ''}${run.stdout ?? ''}${run.stderr ?? ''}`);
  return false;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const shared = JSON.parse(readFileSync(join(trial, 'workspaces.json'), 'utf8'));
  // A program that is not in the list is a project of its own.
  const own = readdirSync(trial).filter((name) => {
    try { return !shared[name] && readdirSync(join(trial, name)).includes('package.blood'); } catch { return false; }
  });
  const all = { ...shared, ...Object.fromEntries(own.map((name) => [name, {}])) };
  const asked = process.argv.slice(2);
  const work = mkdtempSync(join(tmpdir(), 'windows-trial-'));
  let failed = 0;
  try {
    for (const name of asked.length ? asked : Object.keys(all)) {
      if (!all[name]) throw new Error(`there is no workspace "${name}"`);
      const folder = join(work, name);
      make(name, all[name], folder);
      const good = ((!all[name].packages && !all[name].folders) || blood(folder, 'pkg', 'lock')) && blood(folder, 'check');
      console.log(`${good ? 'ok' : 'FAILED'}: ${name}`);
      if (!good) failed += 1;
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  process.exit(failed ? 1 : 0);
}
