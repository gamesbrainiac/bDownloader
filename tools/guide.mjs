#!/usr/bin/env node
// Reads the user guide: its commands, for docker/guide/run, and what is wrong with its pages.
//
//   node tools/guide.mjs
//
// A command is a line of a block marked `sh`. If a block marked `text` comes straight after it, that is what the
// last command prints. Prints one line for each command: its place, the command and that text, the last two in
// base64 and `-` for no text, with a tab between them.
//
// Exit 0 = printed, 1 = something is wrong with the guide.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FOLDER = 'docs/guide';

export function pages(root) {
  return readdirSync(join(root, FOLDER)).filter((name) => name.endsWith('.md')).sort().map((name) => `${FOLDER}/${name}`);
}

// The blocks of a page, and its other lines with their numbers.
function split(text) {
  const blocks = [];
  const prose = [];
  let open = null;
  text.split('\n').forEach((line, i) => {
    const fence = /^\s*```(.*)$/.exec(line);
    if (fence && open) {
      open.end = i + 1;
      blocks.push(open);
      open = null;
    } else if (fence) {
      open = { kind: fence[1].trim(), start: i + 1, lines: [] };
    } else if (open) {
      open.lines.push(line);
    } else {
      prose.push({ line, number: i + 1 });
    }
  });
  return { blocks, prose, open };
}

export function commands(text) {
  const { blocks } = split(text);
  return blocks.flatMap((block, i) => {
    if (block.kind !== 'sh') return [];
    const found = block.lines
      .map((command, n) => ({ command, line: block.start + 1 + n }))
      .filter(({ command }) => command.trim());
    const next = blocks[i + 1];
    if (found.length && next?.kind === 'text' && next.start === block.end + 1) {
      found.at(-1).prints = next.lines.map((line) => `${line}\n`).join('');
    }
    return found;
  });
}

// The name that GitHub gives a heading.
function anchor(heading) {
  return heading.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
}

function anchors(text) {
  return split(text).prose.flatMap(({ line }) => {
    const heading = /^#+ (.*)$/.exec(line);
    return heading ? [anchor(heading[1])] : [];
  });
}

export function problems(root, page) {
  const text = readFileSync(join(root, page), 'utf8');
  const { blocks, prose, open } = split(text);
  const found = [];
  if (open) found.push(`${page}:${open.start}: the block has no end`);
  for (const { kind, start } of blocks) {
    if (kind !== 'sh' && kind !== 'text') found.push(`${page}:${start}: mark the block as sh, which is run, or as text`);
  }
  const run = new Set(commands(text).map(({ command }) => command));
  const here = dirname(join(root, page));
  for (const { line, number } of prose) {
    // A command in a sentence is one that the reader may type, so it has to be among those that are run.
    for (const [, code] of line.matchAll(/`([^`]+)`/g)) {
      if (/^bdownloader\s/.test(code) && !run.has(code)) found.push(`${page}:${number}: no sh block has \`${code}\``);
    }
    const targets = [...line.matchAll(/\]\(([^)]+)\)/g), ...line.matchAll(/\b(?:src|srcset)="([^"]+)"/g)].map((m) => m[1]);
    for (const target of targets) {
      if (/^https:/.test(target)) continue;
      const [path, name] = target.split('#');
      const file = path ? resolve(here, path) : join(root, page);
      if (!existsSync(file)) {
        found.push(`${page}:${number}: there is no ${target}`);
      } else if (name !== undefined && !anchors(readFileSync(file, 'utf8')).includes(name)) {
        found.push(`${page}:${number}: no heading for ${target}`);
      }
    }
  }
  return found;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const wrong = pages(root).flatMap((page) => problems(root, page));
  for (const problem of wrong) console.error(problem);
  if (wrong.length) process.exit(1);
  const base64 = (words) => Buffer.from(words).toString('base64');
  for (const page of pages(root)) {
    for (const { command, line, prints } of commands(readFileSync(join(root, page), 'utf8'))) {
      console.log([`${page}:${line}`, base64(command), prints === undefined ? '-' : base64(prints)].join('\t'));
    }
  }
}
