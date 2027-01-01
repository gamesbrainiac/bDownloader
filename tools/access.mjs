#!/usr/bin/env node
// Checks every Blood package manifest (package.blood) against tools/access.json.
// A package may declare only the host access (caps, test_caps) and FFI that its entry allows.
// Plugins (plugins/*) have further rules, from docs/findings/plugins.md: the compiler does not refuse a
// manifest that widens a plugin's access, so verify runs this before anything builds or runs Blood code.
// Usage: node tools/access.mjs [repoRoot]   Exit 0 = clean, 1 = failures, 2 = cannot run.

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEARCH_DIRS = ['pkg', 'plugins', 'apps', 'examples', 'tools'];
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
  // Nothing under plugins/ is skipped: the workspace takes every directory there.
  const walk = (dir, skip) => {
    for (const entry of readdirSync(dir).sort()) {
      if (skip && (SKIP_DIRS.has(entry) || entry.startsWith('.'))) {
        continue;
      }
      const full = join(dir, entry);
      if (!statSync(full).isDirectory()) {
        continue;
      }
      if (existsSync(join(full, 'package.blood'))) {
        found.push(relative(root, full).split(sep).join('/'));
      }
      walk(full, skip);
    }
  };
  for (const dir of SEARCH_DIRS) {
    const full = join(root, dir);
    if (existsSync(full) && statSync(full).isDirectory()) {
      walk(full, dir !== 'plugins');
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

// ---- Rules for plugins --------------------------------------------------------------------------

const PLUGIN_PREFIX = 'bd.plugins.';

// Every `Head { ... }` block in a manifest, with the names written in it.
function blocks(source, head) {
  const { clean, mask } = scanBlood(source);
  const found = [];
  for (const match of mask.matchAll(new RegExp(`\\b${head}\\s*\\{`, 'g'))) {
    let end = match.index + match[0].length;
    for (let depth = 1; depth > 0 && end < mask.length; end++) {
      depth += mask[end] === '{' ? 1 : mask[end] === '}' ? -1 : 0;
    }
    found.push({ clean: clean.slice(match.index, end), mask: mask.slice(match.index, end) });
  }
  return found.map((block) => ({
    ...block,
    name: /\bname\s*:\s*"([^"]*)"/.exec(block.clean)?.[1],
    via: /\bvia\s*:\s*\[([^\]]*)\]/.exec(block.clean)?.[1].match(/[^",\s]+/g) ?? [],
    // `allow_ffi: false` is the only way to write it that allows nothing.
    allows: [...block.mask.matchAll(/\b(allow_ffi|allow_callbacks)\b(?!\s*:\s*false\b)/g)].map((m) => m[1]),
  }));
}

const EMPTY_CAPS = /\bcaps\s*:\s*\[\s*\]/;

// A plugin's manifest may hold a name, `caps: []` and dependencies written as `Dep { name, caps: [] }`,
// and nothing else. Anything this does not recognise is refused.
function hasPlainShape(source) {
  const { clean } = scanBlood(source);
  const text = '"[^"\\\\\\n]*"';
  const noCaps = 'caps\\s*:\\s*\\[\\s*\\]';
  const named = `name\\s*:\\s*${text}`;
  const dep = `Dep\\s*\\{\\s*(?:${named}\\s*[,\\n]\\s*${noCaps}|${noCaps}\\s*[,\\n]\\s*${named})\\s*,?\\s*\\}`;
  const entry = `(?:${named}|${noCaps}|(?:test_)?deps\\s*:\\s*\\[\\s*(?:${dep}\\s*(?:,\\s*|(?=[D\\]])))*\\])`;
  return new RegExp(`^\\s*Package\\s*\\{\\s*(?:${entry}(?:[ \\t\\r]*[,\\n]\\s*|\\s*(?=\\})))*\\}\\s*$`).test(clean);
}

function checkPluginManifest(path, source, config) {
  const failures = [];
  const parsed = parseManifest(source);
  if (parsed.error) {
    return failures; // checkPackage has said so.
  }
  const dir = path.slice('plugins/'.length);
  if (dir.includes('/') || path === 'plugins') {
    return [`${path}: a plugin is a package directly in plugins/, and holds no other package`];
  }
  const label = `${parsed.name ?? dir} (${path})`;
  if (parsed.name !== PLUGIN_PREFIX + dir) {
    failures.push(`${label}: a plugin here must be named ${PLUGIN_PREFIX}${dir}`);
  }
  const { mask } = scanBlood(source);
  for (const field of ['test_caps', 'ffi', 'src']) {
    if (new RegExp(`\\b${field}\\s*:`).test(mask)) {
      failures.push(`${label} has ${field}, which a plugin may not have`);
    }
  }
  const listed = config.plugins.deps ?? [];
  for (const dep of blocks(source, 'Dep')) {
    if (!listed.includes(dep.name)) {
      failures.push(`${label} depends on ${dep.name}, which is not in access.json's list for plugins`);
    } else if (!EMPTY_CAPS.test(dep.mask)) {
      failures.push(`${label}: its Dep on ${dep.name} must say caps: []`);
    }
  }
  // Missing or non-empty caps are already reported; do not report the shape for them as well.
  if (failures.length === 0 && parsed.capsPresent && parsed.caps.length === 0 && !hasPlainShape(source)) {
    failures.push(`${label}: a plugin's manifest may hold only name, caps, deps and test_deps, written plainly`);
  }
  return failures;
}

// Each .blood file of a plugin declares the plugin's own namespace only, and has no `dbg`, which could
// print credentials, and no `now_ns`, which `caps` does not cover. Both words are refused anywhere in
// the file, so that nothing has to be parsed to find them.
function checkPluginSources(root) {
  const failures = [];
  const walk = (dir) => {
    for (const entry of readdirSync(join(root, dir)).sort()) {
      const path = `${dir}/${entry}`;
      if (statSync(join(root, path)).isDirectory()) {
        walk(path);
        continue;
      }
      if (!entry.endsWith('.blood') || entry === 'package.blood') {
        continue;
      }
      const [, plugin, ...inside] = path.split('/');
      if (inside.length === 0 || !existsSync(join(root, 'plugins', plugin, 'package.blood'))) {
        failures.push(`${path}: a .blood file in plugins/ must belong to a plugin's package`);
        continue;
      }
      const source = readFileSync(join(root, path), 'utf8');
      const own = PLUGIN_PREFIX + plugin;
      const code = source.replace(/^\s*\/\/.*$/gm, '');
      const declared = [...code.matchAll(/\bnamespace\b\s*([\w.]*)/g)].map((m) => m[1]);
      if (declared.length === 0) {
        failures.push(`${path}: declares no namespace; write namespace ${own}`);
      }
      for (const name of declared.filter((name) => name !== own)) {
        failures.push(`${path}: declares namespace ${name}; a plugin may only use ${own}`);
      }
      for (const word of ['dbg', 'now_ns']) {
        if (new RegExp(`\\b${word}\\b`).test(source)) {
          failures.push(`${path}: has ${word}, which a plugin may not use`);
        }
      }
    }
  };
  if (existsSync(join(root, 'plugins'))) {
    walk('plugins');
  }
  return failures;
}

// No `Dep` or `Grant` on the way to a plugin may allow FFI or callbacks: a plugin's C code would then
// run when the program starts. The packages a plugin may use are held to the same list.
function checkWayToPlugins(root, manifests, config) {
  const failures = [];
  const packages = manifests.map((path) => {
    const source = readFileSync(join(root, path, 'package.blood'), 'utf8');
    return { path, source, name: parseManifest(source).name, deps: blocks(source, 'Dep') };
  });
  // Everything that is a plugin or depends, however far, on one.
  const leads = new Set(packages.filter((p) => p.path.startsWith('plugins/')).map((p) => p.name));
  const isPlugin = (name) => leads.has(name) || name?.startsWith(PLUGIN_PREFIX);
  for (let size = -1; size !== leads.size; ) {
    size = leads.size;
    for (const p of packages) {
      if (p.deps.some((dep) => isPlugin(dep.name))) {
        leads.add(p.name);
      }
    }
  }
  const listed = config.plugins.deps ?? [];
  for (const p of packages) {
    for (const dep of p.deps) {
      if (listed.includes(p.name) && !listed.includes(dep.name)) {
        failures.push(`${p.name} (${p.path}) is on the list for plugins, so it may not depend on ${dep.name}`);
      }
      if (isPlugin(dep.name) || listed.includes(p.name)) {
        for (const allow of dep.allows) {
          failures.push(`${p.path}: ${allow} on the Dep on ${dep.name}, which leads to a plugin`);
        }
      }
      const pluginDep = dep.name?.startsWith(PLUGIN_PREFIX);
      if (pluginDep && !p.path.startsWith('plugins/') && !EMPTY_CAPS.test(dep.mask)) {
        failures.push(`${p.path}: the Dep on ${dep.name} must say caps: []`);
      }
    }
  }
  const files = manifests.map((path) => join(path, 'package.blood'));
  for (const file of ['workspace.blood', ...files]) {
    if (!existsSync(join(root, file))) {
      continue;
    }
    for (const grant of blocks(readFileSync(join(root, file), 'utf8'), 'Grant')) {
      if (grant.via.some(isPlugin)) {
        const gives = /\bcaps\s*:/.test(grant.mask) && !EMPTY_CAPS.test(grant.mask);
        for (const what of [...grant.allows, ...(gives ? ['caps'] : [])]) {
          failures.push(`${file}: a Grant via ${grant.via.join(', ')} gives ${what} on the way to a plugin`);
        }
      }
    }
  }
  return failures;
}

// Checks a whole workspace. Returns { checked: [paths], failures: [strings] }.
export function checkWorkspace(root) {
  const config = loadConfig(root);
  const checked = [];
  const failures = [];
  const manifests = findManifests(root);
  for (const path of manifests) {
    checked.push(path);
    const source = readFileSync(join(root, path, 'package.blood'), 'utf8');
    failures.push(...checkPackage(path, source, config));
    if (path === 'plugins' || path.startsWith('plugins/')) {
      failures.push(...checkPluginManifest(path, source, config));
    }
  }
  failures.push(...checkPluginSources(root), ...checkWayToPlugins(root, manifests, config));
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
