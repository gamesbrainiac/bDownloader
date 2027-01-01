#!/usr/bin/env node
// Writes the plugin registry from the packages in plugins/: pkg/registry (bd.registry) with the plugins
// of a release build, and pkg/testregistry (bd.testregistry) with all of them, for tests. A release
// build depends on bd.registry only, so what it holds back is not compiled into it.
// A plugin is a package in plugins/ with `pub const MANIFEST` and `pub fn step`; one with neither is
// still empty and is left out. Only what can be read here without running code is accepted.
// Usage: node tools/registry.mjs [--check] [repoRoot]
// Exit 0 = written or up to date, 1 = bad plugins or out of date, 2 = cannot run.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { scanBlood } from './access.mjs';

// The one plugin that may send secrets over plain http.
const PLAIN_HTTP = 'fakehost';

// TorBox forbids public applications without its written permission. The owner records that it was given in
// docs/protocols/torbox.md, as one line of its own in a section `## Written permission`:
//
//     TorBox written permission: granted 2027-03-04, <where it is kept>
//
// Anything else, such as no file, no section, no date or a second such line, leaves the plugin out.
const RECORD = 'TorBox written permission:';

export function hasTorboxPermission(text) {
  // An example in a code block or a comment is no record, and neither is what follows one that never ends.
  const plain = text
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '\n')
    .replace(/^ *(`{3,}|~{3,})[\s\S]*?(?:^ *\1[`~]* *$|(?![\s\S]))/gm, '\n');
  const records = (part) => part.split('\n').filter((line) => line.startsWith(RECORD));
  const section = /^## Written permission *$([\s\S]*?)(?=^#{1,2} |(?![\s\S]))/m.exec(plain);
  if (!section || records(plain).length !== 1 || records(section[1]).length !== 1) return false;
  const found = /^ granted (\d{4}-\d{2}-\d{2}), *\S.*$/.exec(records(section[1])[0].slice(RECORD.length));
  if (!found) return false;
  const day = new Date(`${found[1]}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(found[1]);
}

// The plugins that a release build does not have, and why.
export function heldBack(root) {
  const held = new Map([['fakehost', 'it is for tests only']]);
  let notes = '';
  try {
    notes = readFileSync(join(root, 'docs', 'protocols', 'torbox.md'), 'utf8');
  } catch {
    // Without the notes there is no record.
  }
  if (!hasTorboxPermission(notes)) held.set('torbox', "TorBox's written permission is not recorded");
  return held;
}

const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

// The text of each top-level field of the MANIFEST constant, or undefined if it is not written plainly.
function manifestFields({ clean, mask }) {
  const head = /\bpub\s+const\s+MANIFEST\s*:\s*bd\.plugin\.Manifest\s*=\s*bd\.plugin\.Manifest\s*\{/.exec(mask);
  if (!head) return undefined;
  let depth = 1;
  let start = head.index + head[0].length;
  const fields = [];
  for (let i = start; i < mask.length; i++) {
    if ('{[('.includes(mask[i])) depth++;
    else if ('}])'.includes(mask[i])) depth--;
    if (depth === 0 || (depth === 1 && (mask[i] === ',' || mask[i] === '\n'))) {
      const text = clean.slice(start, i).trim();
      // A value may start on the line after its name.
      if (text && !text.endsWith(':')) {
        fields.push(text);
        start = i + 1;
      } else if (!text) start = i + 1;
      if (depth === 0) return fields;
    }
  }
  return undefined;
}

function readPlugin(root, dir) {
  const path = `plugins/${dir}`;
  const errors = [];
  const sources = readdirSync(join(root, path), { recursive: true })
    .filter((file) => file.endsWith('.blood') && !file.endsWith('package.blood'))
    .sort()
    .map((file) => scanBlood(readFileSync(join(root, path, file), 'utf8')));
  const has = (pattern) => sources.some(({ mask }) => pattern.test(mask));

  if (dir !== PLAIN_HTTP && has(/\bplain_http\b/)) {
    errors.push(`${path}: has plain_http, which only plugins/${PLAIN_HTTP} may have`);
  }
  if (!has(/\bMANIFEST\b|\bfn\s+step\b/)) return { errors };
  if (!has(/\bpub\s+const\s+MANIFEST\b/) || !has(/\bpub\s+fn\s+step\b/)) {
    errors.push(`${path}: a plugin needs both \`pub const MANIFEST\` and \`pub fn step\``);
    return { errors };
  }

  const fields = sources.map(manifestFields).find((found) => found);
  if (!fields || fields.some((field) => !/^[a-z_]+\s*:/.test(field))) {
    errors.push(`${path}: write MANIFEST as \`bd.plugin.Manifest { name: value, .. }\`, each field with its value`);
    return { errors };
  }
  const values = new Map(fields.map((field) => [/^[a-z_]+/.exec(field)[0], field.replace(/^[a-z_]+\s*:\s*/, '')]));
  if (values.get('id') !== `"${dir}"`) errors.push(`${path}: its MANIFEST must have id: "${dir}"`);
  const list = values.get('links') ?? '[]';
  const links = [...list.matchAll(/"([^"]*)"/g)].map((match) => match[1]);
  if (!/^\[\s*(?:"[^"\\]*"\s*(?:,\s*|(?=\])))*\]$/.test(list) || !links.every((host) => HOST.test(host))) {
    errors.push(`${path}: links must be a list of host names in lower case, such as ["example.test"]`);
    return { errors };
  }
  return { errors, plugin: { id: dir, links } };
}

// Two plugins claim one host if one declares it and the other declares it, or a host that it is under.
function conflicts(plugins) {
  const errors = [];
  const under = (host, other) => host === other || host.endsWith(`.${other}`);
  plugins.forEach((first, i) => {
    for (const second of plugins.slice(i + 1)) {
      for (const a of first.links) {
        for (const b of second.links) {
          if (under(a, b) || under(b, a)) {
            const what = a === b ? a : `${a} and ${b}`;
            errors.push(`plugins/${first.id} and plugins/${second.id} both claim ${what}`);
          }
        }
      }
    }
  });
  return errors;
}

export function readPlugins(root) {
  const dir = join(root, 'plugins');
  const found = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, 'package.blood')))
    .map((entry) => entry.name)
    .sort()
    .map((name) => readPlugin(root, name));
  const plugins = found.flatMap((each) => each.plugin ?? []);
  return { plugins, errors: [...found.flatMap((each) => each.errors), ...conflicts(plugins)] };
}

const NOTE = '// Written by tools/registry.mjs from the packages in plugins/. Do not edit: run it again.';

function registry(folder, name, what, plugins) {
  const deps = ['bd.plugin', ...plugins.map(({ id }) => `bd.plugins.${id}`)];
  const entries = plugins.map(
    ({ id }) =>
      `        bd.plugin.Plugin { manifest: bd.plugins.${id}.MANIFEST, step: bd.plugins.${id}.step },\n`,
  );
  return {
    [`${folder}/package.blood`]:
      `${NOTE}\nPackage {\n    name: "${name}"\n    caps: []\n    deps: [\n` +
      deps.map((dep) => `        Dep { name: "${dep}", caps: [] }\n`).join('') +
      '    ]\n}\n',
    [`${folder}/plugins_gen.blood`]:
      `${NOTE}\nnamespace ${name}\n\n/// ${what}, in the order of their names.\n` +
      'pub fn plugins() -> Vec<bd.plugin.Plugin> {\n' +
      (entries.length ? `    [\n${entries.join('')}    ]\n` : '    []\n') +
      '}\n',
  };
}

// The generated files by path.
export function generate(plugins, held) {
  const released = plugins.filter(({ id }) => !held.has(id));
  return {
    ...registry('pkg/registry', 'bd.registry', 'The plugins of a release build', released),
    ...registry('pkg/testregistry', 'bd.testregistry', 'Every plugin, for test builds only', plugins),
  };
}

function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: { check: { type: 'boolean' } }, allowPositionals: true });
  } catch (error) {
    console.error(`registry: ${error.message}\nusage: node tools/registry.mjs [--check] [repoRoot]`);
    return 2;
  }
  const root = parsed.positionals[0] ?? fileURLToPath(new URL('..', import.meta.url));
  let result;
  try {
    result = readPlugins(root);
  } catch (error) {
    console.error(`registry: cannot run: ${error.message}`);
    return 2;
  }
  if (result.errors.length) {
    for (const error of result.errors) console.error(`FAIL ${error}`);
    return 1;
  }
  const stale = [];
  for (const [path, text] of Object.entries(generate(result.plugins, heldBack(root)))) {
    const file = join(root, path);
    if (existsSync(file) && readFileSync(file, 'utf8') === text) continue;
    stale.push(path);
    if (!parsed.values.check) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
  }
  if (parsed.values.check && stale.length) {
    console.error(`registry: out of date: ${stale.join(', ')}. Run node tools/registry.mjs`);
    return 1;
  }
  console.log(`registry: ${result.plugins.length} plugin(s), ${stale.length} file(s) written`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}
