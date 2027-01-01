#!/usr/bin/env node
// Checks every Blood package manifest (package.blood) against tools/access.json.
// A package may declare only the host access (caps, test_caps) and FFI that its entry allows.
// Usage: node tools/access.mjs [repoRoot]   Exit 0 = clean, 1 = failures, 2 = cannot run.

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEARCH_DIRS = ['pkg', 'plugins', 'apps', 'tools'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'target', 'build']);
const CAP_PATTERN = /^\.[A-Za-z][A-Za-z0-9_]*$/;

// Returns { clean, mask }. `clean` is the source with comments blanked out (strings kept).
// `mask` is `clean` with string contents blanked as well, so structural scanning can ignore
// braces, brackets and colons that sit inside strings. Both have the same length as the source.
export function scanBlood(source) {
  const clean = [];
  const mask = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];
    if (c === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') {
        clean.push(' ');
        mask.push(' ');
        i++;
      }
      continue;
    }
    if (c === '/' && next === '*') {
      let depth = 0;
      do {
        if (source[i] === '/' && source[i + 1] === '*') {
          depth++;
          clean.push(' ', ' ');
          mask.push(' ', ' ');
          i += 2;
        } else if (source[i] === '*' && source[i + 1] === '/') {
          depth--;
          clean.push(' ', ' ');
          mask.push(' ', ' ');
          i += 2;
        } else {
          const ch = source[i] === '\n' ? '\n' : ' ';
          clean.push(ch);
          mask.push(ch);
          i++;
        }
      } while (depth > 0 && i < source.length);
      continue;
    }
    if (c === '"') {
      const triple = source.startsWith('"""', i);
      const quote = triple ? '"""' : '"';
      clean.push(...quote);
      mask.push(...quote);
      i += quote.length;
      while (i < source.length && !source.startsWith(quote, i)) {
        if (source[i] === '\\' && !triple) {
          clean.push(source[i], source[i + 1] ?? ' ');
          mask.push(' ', ' ');
          i += 2;
          continue;
        }
        clean.push(source[i]);
        mask.push(source[i] === '\n' ? '\n' : ' ');
        i++;
      }
      if (i < source.length) {
        clean.push(...quote);
        mask.push(...quote);
        i += quote.length;
      }
      continue;
    }
    clean.push(c);
    mask.push(c);
    i++;
  }
  return { clean: clean.join(''), mask: mask.join('') };
}

// Reads the top-level fields of the `Package { ... }` block. Nested braces (such as each
// `Dep { ... }` or an `ffi: Ffi { ... }` value) are blanked out, so only depth-1 fields remain.
export function parseManifest(source) {
  const { clean, mask } = scanBlood(source);
  const header = /\bPackage\s*\{/.exec(mask);
  if (!header) {
    return { error: 'no Package block' };
  }
  const open = header.index + header[0].length - 1;

  let depth = 0;
  let end = mask.length;
  let fieldsMask = '';
  let fieldsClean = '';
  for (let i = open; i < mask.length; i++) {
    const ch = mask[i];
    if (ch === '{') {
      depth++;
      if (depth > 1) {
        fieldsMask += ' ';
        fieldsClean += ' ';
      }
      continue;
    }
    if (ch === '}') {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
      fieldsMask += ' ';
      fieldsClean += ' ';
      continue;
    }
    if (depth === 1) {
      fieldsMask += ch;
      fieldsClean += clean[i];
    } else {
      fieldsMask += ' ';
      fieldsClean += ' ';
    }
  }
  if (end === mask.length && depth !== 0) {
    return { error: 'unclosed Package block' };
  }

  // Top-level fields: `key: value`, where the value runs up to the next top-level key.
  const fields = {};
  const keyPattern = /(?:^|[\s,{])([A-Za-z_]\w*)\s*:/g;
  const keys = [];
  let m;
  while ((m = keyPattern.exec(fieldsMask)) !== null) {
    keys.push({ key: m[1], start: m.index + m[0].length, at: m.index });
  }
  for (let k = 0; k < keys.length; k++) {
    const stop = k + 1 < keys.length ? keys[k + 1].at : fieldsMask.length;
    if (!(keys[k].key in fields)) {
      fields[keys[k].key] = {
        mask: fieldsMask.slice(keys[k].start, stop).trim(),
        clean: fieldsClean.slice(keys[k].start, stop).trim(),
      };
    }
  }

  const result = { fields, usesFfi: false, ffiAllowedInManifest: false };

  const name = fields.name;
  if (!name || !/^"[^"]*"$/.test(name.mask)) {
    result.name = undefined;
  } else {
    result.name = name.clean.slice(1, -1);
  }

  result.caps = parseCapList(fields.caps);
  result.testCaps = parseCapList(fields.test_caps);
  result.capsPresent = 'caps' in fields;

  // FFI is used when the package declares an `ffi` value other than `.None`, or when any
  // `allow_ffi: true` appears in the manifest (top-level or inside a Dep).
  const ffi = fields.ffi;
  if (ffi && ffi.mask.length > 0 && !/^\.None\b/.test(ffi.mask)) {
    result.usesFfi = true;
  }
  if (/\ballow_ffi\s*:\s*true\b/.test(mask)) {
    result.usesFfi = true;
  }
  return result;
}

function parseCapList(field) {
  if (!field) {
    return undefined;
  }
  const list = /^\[([^\]]*)\]/.exec(field.mask);
  if (!list) {
    return { error: `expected a list, found "${field.mask.slice(0, 40)}"` };
  }
  const items = list[1]
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const bad = items.find((item) => !CAP_PATTERN.test(item));
  if (bad) {
    return { error: `unreadable capability "${bad}"` };
  }
  return items;
}

export function loadConfig(root) {
  const path = join(root, 'tools', 'access.json');
  const config = JSON.parse(readFileSync(path, 'utf8'));
  if (!config.packages || !config.plugins) {
    throw new Error('access.json needs "packages" and "plugins"');
  }
  return config;
}

// Finds every package.blood in the root and under pkg/, plugins/, apps/ and tools/.
// Returns directory paths relative to root, with "/" separators and "." for the root.
export function findManifests(root) {
  const found = [];
  if (existsSync(join(root, 'package.blood'))) {
    found.push('.');
  }
  const walk = (dir) => {
    for (const entry of readdirSync(dir).sort()) {
      if (SKIP_DIRS.has(entry) || entry.startsWith('.')) {
        continue;
      }
      const full = join(dir, entry);
      if (!statSync(full).isDirectory()) {
        continue;
      }
      if (existsSync(join(full, 'package.blood'))) {
        found.push(relative(root, full).split(sep).join('/'));
      }
      walk(full);
    }
  };
  for (const dir of SEARCH_DIRS) {
    const full = join(root, dir);
    if (existsSync(full) && statSync(full).isDirectory()) {
      walk(full);
    }
  }
  return found;
}

// Checks one package. `source` is the manifest text. Returns a list of failure strings.
export function checkPackage(path, source, config) {
  const failures = [];
  const parsed = parseManifest(source);
  if (parsed.error) {
    return [`${path}: cannot read package.blood: ${parsed.error}`];
  }
  const label = parsed.name ? `${parsed.name} (${path})` : path;
  if (!parsed.name) {
    failures.push(`${label}: package.blood has no readable name`);
  }

  const isPlugin = path === 'plugins' || path.startsWith('plugins/');
  let allowed;
  if (isPlugin) {
    allowed = config.plugins;
  } else {
    const entry = config.packages[path];
    if (!entry) {
      failures.push(`${label}: not listed in tools/access.json`);
      return failures;
    }
    if (parsed.name && entry.name !== parsed.name) {
      failures.push(`${label}: access.json names this package "${entry.name}"`);
    }
    allowed = entry;
  }

  if (!parsed.capsPresent) {
    failures.push(`${label}: missing caps; declare caps: [] if it needs no host access`);
  }
  for (const [field, list] of [
    ['caps', parsed.caps],
    ['test_caps', parsed.testCaps],
  ]) {
    if (list === undefined) {
      continue;
    }
    if (list.error) {
      failures.push(`${label}: ${field}: ${list.error}`);
      continue;
    }
    for (const cap of list) {
      if (!allowed.caps.includes(cap)) {
        failures.push(`${label} declares ${cap} in ${field}, which access.json does not allow`);
      }
    }
  }
  if (parsed.usesFfi && !allowed.ffi) {
    failures.push(`${label} uses FFI, which access.json does not allow`);
  }
  return failures;
}

// Checks a whole workspace. Returns { checked: [paths], failures: [strings] }.
export function checkWorkspace(root) {
  const config = loadConfig(root);
  const checked = [];
  const failures = [];
  for (const path of findManifests(root)) {
    checked.push(path);
    const source = readFileSync(join(root, path, 'package.blood'), 'utf8');
    failures.push(...checkPackage(path, source, config));
  }
  return { checked, failures };
}

function main(argv) {
  const here = fileURLToPath(new URL('.', import.meta.url));
  const root = argv[0] ?? join(here, '..');
  let result;
  try {
    result = checkWorkspace(root);
  } catch (err) {
    console.error(`access: cannot run: ${err.message}`);
    return 2;
  }
  for (const path of result.checked) {
    console.log(`checked ${path}`);
  }
  if (result.failures.length > 0) {
    for (const failure of result.failures) {
      console.error(`FAIL ${failure}`);
    }
    console.error(`access: ${result.failures.length} failure(s) in ${result.checked.length} package(s)`);
    return 1;
  }
  console.log(`access: ${result.checked.length} package(s) within access.json`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}
