#!/usr/bin/env node
// Gathers the licences of everything that is in a release of the app, and fails if one is missing.
// What is in it is read from the workspace that was built: the packages that the app depends on, and the
// native libraries that those link. ./build runs it.
//
//   node licences.mjs linux|macos|windows <workspace> <checkout> <libcurl licenses> <blood licences> <out> [libwgpu_native.a]
//
// Exit: 0 written, 1 a part has no licence, 2 could not run.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const APP = 'bd.app'; // The program for plugin files on Windows has only parts of it.
const BLOOD = ['blood.txt', 'blood-third-party.txt', 'blood-unicode.txt'];
// The licence files of each native library that a package may link. None: a library of the system, which is not
// in our files.
const LIBRARIES = {
  curl: ['curl'],
  anomaly_awslc_ssl: ['LICENSE.aws-lc', 'NOTICE.aws-lc'],
  anomaly_awslc_crypto: ['LICENSE.aws-lc', 'NOTICE.aws-lc'],
  anomaly_argon2: ['LICENSE.argon2'],
  wgpu_native: ['wgpu-native.txt'],
  'wayland-client': [], xkbcommon: [], xcb: [], 'xcb-randr': [], harfbuzz: [], fontconfig: [], freetype: [],
  'dbus-1': [], dl: [],
  // The names of AWS-LC's libraries beside our libcurl on Windows (../windows/functions.ps1).
  libssl: ['LICENSE.aws-lc', 'NOTICE.aws-lc'],
  libcrypto: ['LICENSE.aws-lc', 'NOTICE.aws-lc'],
  ...Object.fromEntries(['ws2_32', 'crypt32', 'advapi32', 'bcrypt', 'iphlpapi', 'secur32', 'user32', 'gdi32', 'shell32', 'ole32', 'oleaut32',
    'uuid', 'd3d12', 'dxgi', 'dxguid', 'dwrite', 'dcomp', 'dwmapi', 'imm32', 'userenv'].map((name) => [name, []])),
};
// Blood's own packages that link AWS-LC, which their package.blood, in Blood's cache, says.
const FETCHED_LINKS = { 'tls.awslc': ['anomaly_awslc_ssl', 'anomaly_awslc_crypto'], 'crypto.awslc': ['anomaly_awslc_crypto', 'anomaly_argon2'] };

const uncommented = (text) => text.split('\n').filter((line) => !line.trim().startsWith('//')).join('\n');

function packagesUnder(dir, found = new Map()) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) packagesUnder(path, found);
    else if (name === 'package.blood') {
      const text = uncommented(readFileSync(path, 'utf8'));
      const own = /\bname:\s*"([^"]+)"/.exec(text)?.[1];
      if (own) found.set(own, { dir, text });
    }
  }
  return found;
}

function locked(text) {
  const deps = new Map();
  for (const block of text.split('LockedDep {').slice(1)) {
    const name = /\bname: "([^"]+)"/.exec(block)[1];
    const url = /\burl: "([^"]+)"/.exec(block)[1];
    const needs = /\bdeps: \[([^\]]*)\]/.exec(block)?.[1].match(/[\w.]+/g) ?? [];
    deps.set(name, { url, needs });
  }
  return deps;
}

// What a package.blood links on this system: the text of its `common` block and of the system's own.
export function linked(text, system) {
  const blocks = [];
  for (const match of text.matchAll(/\b(common|linux|macos|windows):\s*Link\s*\{/g)) {
    if (match[1] !== 'common' && match[1] !== system) continue;
    let end = match.index + match[0].length;
    for (let depth = 1; depth && end < text.length; end++) depth += { '{': 1, '}': -1 }[text[end]] ?? 0;
    blocks.push(text.slice(match.index, end));
  }
  return blocks.join('\n');
}

// The licence files that the app needs, by the part that needs them.
export function partsOf(workspace, system) {
  const own = packagesUnder(workspace);
  const fetched = locked(readFileSync(join(workspace, 'package.lock'), 'utf8'));
  const parts = new Map([['bDownloader', ['bdownloader.txt']], ['Blood\'s standard library', BLOOD]]);
  const problems = [];
  const link = (by, library) => {
    const files = LIBRARIES[library];
    if (!files) problems.push(`${by} links ${library}, whose licence is not known`);
    else if (files.length) parts.set(library, files);
  };
  const seen = new Set();
  const queue = [APP];
  while (queue.length) {
    const name = queue.pop();
    if (seen.has(name)) continue;
    seen.add(name);
    const here = own.get(name);
    const remote = fetched.get(name);
    if (here) {
      queue.push(...[...here.text.matchAll(/\bDep\s*\{\s*name:\s*"([^"]+)"/g)].map((m) => m[1]));
      const folder = relative(workspace, here.dir).replaceAll('\\', '/');
      if (/^(third_party\/)?blood-ui\//.test(folder)) parts.set(name, BLOOD);
      else if (/^(apps|pkg|plugins)\//.test(folder)) parts.set(name, ['bdownloader.txt']);
      else problems.push(`${name} in ${folder} has no known licence`);
      const native = linked(here.text, system);
      for (const [, list] of native.matchAll(/\blibs:\s*\[([^\]]*)\]/g)) {
        for (const [, library] of list.matchAll(/"(?:optional=)?([^"]+)"/g)) link(name, library);
      }
      if (/"wamr\/core\//.test(native)) parts.set('WebAssembly Micro Runtime', ['wamr.txt']);
      if (name === 'bd.pluginstore') parts.set('Public Suffix List', ['public-suffix-list.txt']);
    } else if (remote) {
      queue.push(...remote.needs);
      if (remote.url === 'https://github.com/anomalyco/blood.git') parts.set(name, BLOOD);
      else problems.push(`${name} from ${remote.url} has no known licence`);
      for (const library of FETCHED_LINKS[name] ?? []) link(name, library);
    } else {
      problems.push(`${name} is a package that is neither in the workspace nor in package.lock`);
    }
  }
  return { parts, problems };
}

// Every Rust crate in wgpu-native's library must be named in our file of its licences.
export function unnamedCrates(members, notice) {
  const named = new Set([...notice.matchAll(/^crate (\w+)/gm)].map((m) => m[1]).concat('wgpu_native'));
  const crates = new Set(members.map((m) => m.split('.')[0].replace(/-[0-9a-f]{16}.*/, '')));
  // compiler_builtins also has members that are named by a checksum only.
  return [...crates].filter((c) => c && !/^[0-9a-f]{16}-/.test(c) && !named.has(c)).sort();
}

function main([system, workspace, root, curl, blood, out, wgpu]) {
  if (!['linux', 'macos', 'windows'].includes(system) || !out) {
    console.error('usage: licences.mjs linux|macos|windows <workspace> <checkout> <libcurl licenses> <blood licences> <out> [libwgpu_native.a]');
    return 2;
  }
  const sources = {
    'bdownloader.txt': join(root, 'LICENSE'),
    'blood.txt': join(blood, 'LICENSE'),
    'blood-third-party.txt': join(blood, 'THIRD-PARTY-NOTICES.md'),
    'blood-unicode.txt': join(blood, 'UNICODE-LICENSE.txt'),
    curl: join(curl, 'curl'),
    'LICENSE.aws-lc': join(curl, 'LICENSE.aws-lc'),
    'NOTICE.aws-lc': join(curl, 'NOTICE.aws-lc'),
    'LICENSE.argon2': join(curl, 'LICENSE.argon2'),
    'wamr.txt': join(root, 'packaging', 'licences', 'wamr.txt'),
    'public-suffix-list.txt': join(root, 'packaging', 'licences', 'public-suffix-list.txt'),
    'wgpu-native.txt': join(root, 'packaging', 'app', 'licences', 'wgpu-native.txt'),
  };
  const { parts, problems } = partsOf(workspace, system);
  mkdirSync(out, { recursive: true });
  const lines = [];
  for (const [part, files] of [...parts].sort()) {
    for (const file of files) {
      const source = sources[file];
      if (!existsSync(source) || !statSync(source).size) problems.push(`${part}: the licence file ${file} is missing`);
      else copyFileSync(source, join(out, file));
    }
    lines.push(`${part}\t${files.join(' ')}`);
  }
  if (wgpu && parts.has('wgpu_native')) {
    const members = execFileSync('ar', ['t', wgpu], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n');
    const notice = readFileSync(sources['wgpu-native.txt'], 'utf8');
    for (const crate of unnamedCrates(members, notice)) {
      problems.push(`wgpu-native has the crate ${crate}, which licences/wgpu-native.txt does not name`);
    }
  }
  if (problems.length) {
    for (const problem of problems) console.error(`licences: ${problem}`);
    return 1;
  }
  writeFileSync(join(out, 'bundled.txt'), `${lines.join('\n')}\n`);
  console.log(`licences: ${lines.length} parts, each with its licence`);
  return 0;
}

if (process.argv[1]?.endsWith('licences.mjs')) process.exitCode = main(process.argv.slice(2));
