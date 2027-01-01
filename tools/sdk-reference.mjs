#!/usr/bin/env node
// Writes the reference of the plugin SDK from the doc comments in the package that the list names.
// What is public, and each description, come from `blood map` and `blood show`, not from reading code.
// Usage: node tools/sdk-reference.mjs [--check] [--root <dir>] [--list <file>] [--out <file>]
// --check writes nothing, and fails if the reference is out of date.
// Exit 0 = written or up to date, 1 = incomplete or out of date, 2 = cannot run.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const here = fileURLToPath(new URL('..', import.meta.url));

function stop(message) {
  console.error(`sdk-reference: ${message}`);
  process.exit(2);
}

let options;
try {
  ({ values: options } = parseArgs({
    options: {
      check: { type: 'boolean' },
      root: { type: 'string', default: here },
      list: { type: 'string', default: 'tools/sdk.json' },
      out: { type: 'string', default: 'docs/plugins/reference.md' },
    },
  }));
} catch (error) {
  stop(error.message);
}
const root = resolve(options.root);

// Another `blood` on the same source at the same time makes this one give up, which says nothing about the source.
const SUPERSEDED = 'superseded by a newer owner';

function blood(args, tries = 5) {
  try {
    const env = { ...process.env, BLOOD_TOOLCHAIN: 'local', BLOOD_TOOLCHAIN_AUTO: '0' };
    const out = execFileSync('blood', ['--json', ...args], { cwd: root, env, encoding: 'utf8', maxBuffer: 1 << 28 });
    return JSON.parse(out);
  } catch (error) {
    let why = error.stdout || error.message;
    try {
      const answer = JSON.parse(why);
      why = answer.diagnostics?.join('\n') || answer.message || why;
    } catch {
      // Not JSON: show it as it is.
    }
    if (tries > 1 && String(why).includes(SUPERSEDED)) return blood(args, tries - 1);
    stop(`blood ${args.slice(0, 2).join(' ')} failed: ${why}`);
  }
}

const list = JSON.parse(readFileSync(resolve(root, options.list), 'utf8'));
const full = (name) => `${list.namespace}.${name}`;
const short = (text) => text.replaceAll(`${list.namespace}.`, '').replace(/\bstd\./g, '');

if (!existsSync(join(root, list.package))) stop(`no such package: ${list.package}`);
const sources = readdirSync(join(root, list.package), { recursive: true })
  .filter((file) => file.endsWith('.blood') && !file.startsWith('.') && !/(_tests|package)\.blood$/.test(file))
  .map((file) => join(list.package, file))
  .sort();

const publicNames = blood(['map', '--sig', '--limit', '100000', ...sources])
  .sigs.filter((s) => s.kind !== 'impl' && s.sig.startsWith('pub ') && sources.includes(s.file))
  .map((s) => s.name.slice(list.namespace.length + 1));

const listed = list.groups.flatMap((group) => group.items);
const problems = [];
const isInternal = (name) =>
  list.internal.includes(name) || (name.includes('.') && list.internal.includes(name.slice(0, name.lastIndexOf('.'))));
for (const name of publicNames) {
  if (!listed.includes(name) && !isInternal(name)) {
    problems.push(`${full(name)} is public but is neither in the SDK list nor internal (${options.list})`);
  }
}
for (const name of [...listed, ...list.internal]) {
  if (!publicNames.includes(name)) problems.push(`${full(name)} is in ${options.list} but is not a public item`);
}

// `show` with one name answers with the item itself, and with more names with a list of them.
function show(flags, names) {
  if (!names.length) return [];
  const answer = blood(['show', ...flags, ...names]);
  return answer.items ?? [answer];
}
const found = listed.filter((name) => publicNames.includes(name));
const docs = show(['--docs'], found.map(full));
const code = new Map(show([], found.map(full)).map((item) => [item.name, item.text]));

// The parts of a type that an author sees: fields, variants or the methods of a service.
function members(item) {
  const source = code.get(item.name).replace(/^\s*\/\/.*$/gm, '');
  const struct = /\bstruct\b/.test(item.sig);
  return item.member_docs
    .map((member) => {
      if (!struct) return member;
      const field = new RegExp(`\\bpub\\s+${member.name}\\s*:\\s*([^\\n]*)`).exec(source);
      if (!field) return undefined;
      const value = /\s=\s*(.*?)\s*(?:,\s*pub\b.*|\}\s*)?$/.exec(field[1]);
      return { ...member, fallback: value?.[1] };
    })
    .filter(Boolean);
}

const entries = new Map();
for (const item of docs) {
  const name = item.name.slice(list.namespace.length + 1);
  const parts = members(item);
  if (!item.doc.trim()) problems.push(`${item.file}: ${item.name} has no description`);
  for (const part of parts) {
    if (!part.doc.trim()) problems.push(`${item.file}: ${item.name}.${part.name} has no description`);
  }
  entries.set(name, { item, parts });
}

// The anchors that GitHub gives the headings, in the order of the page.
const used = new Map();
function anchor(heading) {
  const slug = heading.toLowerCase().replace(/[^a-z0-9 _-]/g, '').replaceAll(' ', '-');
  const seen = used.get(slug) ?? 0;
  used.set(slug, seen + 1);
  return seen ? `${slug}-${seen}` : slug;
}
const groupAnchors = [];
const anchors = new Map();
anchor('Plugin SDK reference');
for (const group of list.groups) {
  groupAnchors.push(anchor(group.title));
  for (const name of group.items) anchors.set(name, anchor(name));
}

const link = (name, text = name) => `[\`${text}\`](#${anchors.get(name)})`;

// `[[Name]]` and `[[Name.member]]` in a doc comment.
const prose = (text) =>
  text.replace(/\[\[([\w.]+)\]\]/g, (_, target) => {
    const name = anchors.has(target) ? target : target.slice(0, target.lastIndexOf('.'));
    return anchors.has(name) ? link(name, target) : `\`${target}\``;
  });

// A type as code, with a link for each part of it that is in the SDK.
function type(text) {
  // Not a name of another package, such as `bd.consent.Header`.
  const pieces = short(text).split(/(?<![\w.])([A-Z]\w*)\b/);
  let out = '';
  let plain = '';
  const flush = () => {
    if (plain) out += `\`${plain}\``;
    plain = '';
  };
  for (const piece of pieces) {
    if (anchors.has(piece)) {
      flush();
      out += link(piece);
    } else plain += piece;
  }
  flush();
  return out;
}

const indent = (text) => text.replaceAll('\n', '\n  ').replace(/ +$/gm, '');

function section(name) {
  const { item, parts } = entries.get(name);
  const signature = short(item.sig);
  const lines = [`### ${name}`, ''];
  const constant = / const /.test(item.sig) && /=\s*(.+)/.exec(code.get(item.name));
  lines.push('```blood', constant ? `${signature} = ${constant[1].trim()}` : signature, '```', '', prose(item.doc.trim()), '');
  if (/\bfn\b/.test(signature) && !parts.length) {
    const uses = [...new Set(signature.slice(signature.indexOf('(')).match(/(?<![\w.])[A-Z]\w*/g))].filter((t) => anchors.has(t));
    if (uses.length) lines.push(`Types: ${uses.map((t) => link(t)).join(', ')}`, '');
  }
  if (parts.length) {
    const kind = /\bstruct\b/.test(item.sig) ? 'Fields' : /\benum\b/.test(item.sig) ? 'Variants' : 'Methods';
    lines.push(`${kind}:`, '');
    for (const part of parts) {
      const ty = part.ty ?? '';
      let head = `**\`${part.name}\`**`;
      if (kind === 'Fields') head += ` ${type(ty)}`;
      else if (ty.startsWith('{')) head += ` ${type(ty)}`;
      if (part.fallback !== undefined) head += ` (optional, default \`${part.fallback}\`)`;
      lines.push(`- ${head} — ${indent(prose(part.doc.trim()))}`);
    }
    lines.push('');
  }
  return lines;
}

function page() {
  const out = [
    '<!-- Made by tools/sdk-reference.mjs from the doc comments in ' + list.package + '. Do not edit. -->',
    '',
    '# Plugin SDK reference',
    '',
    `Every item is in the namespace \`${list.namespace}\`, so write \`${full(listed[0])}\` for \`${listed[0]}\`.`,
    '',
    ...list.groups.map((group, i) => `- [${group.title}](#${groupAnchors[i]}): ${group.items.map((n) => link(n)).join(', ')}`),
    '',
  ];
  for (const group of list.groups) {
    out.push(`## ${group.title}`, '', prose(group.intro), '');
    for (const name of group.items) out.push(...section(name));
  }
  return out.join('\n');
}

function fail() {
  for (const problem of problems) console.error(`sdk-reference: ${problem}`);
  process.exit(1);
}
if (problems.length) fail();

const out = resolve(root, options.out);
const text = page();
if (!options.check) {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, text);
  console.log(`sdk-reference: wrote ${options.out}`);
} else if (!existsSync(out) || readFileSync(out, 'utf8') !== text) {
  problems.push(`${options.out} is out of date: run node tools/sdk-reference.mjs`);
  fail();
} else console.log(`sdk-reference: ${options.out} is up to date`);
