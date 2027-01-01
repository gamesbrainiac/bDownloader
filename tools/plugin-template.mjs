#!/usr/bin/env node
// Blood cannot put a file into a program, so the files of templates/plugin are also in pkg/author/template.blood, for
// `bdownloader plugin new`.
//
//   node tools/plugin-template.mjs            writes it
//   node tools/plugin-template.mjs --check    exits with 1 if it is not what the template gives
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = 'templates/plugin';
const target = 'pkg/author/template.blood';

export function made(files) {
  const entries = files.map(([name, text]) => {
    if (text.includes('"""')) throw new Error(`${source}/${name}: """ cannot be in it`);
    if (!text.endsWith('\n') || text.includes('\r')) throw new Error(`${source}/${name}: every line must end with a line feed`);
    return `    ("${name}", """\n${text.replaceAll('\\', '\\\\').replaceAll('$', '$$$$')}"""),\n`;
  });
  return `// Made by tools/plugin-template.mjs from ${source}. Do not edit it here.
namespace bd.author

const TEMPLATE: [(str, str); ${files.length}] = [
${entries.join('')}]
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const names = readdirSync(join(root, source)).sort();
  const text = made(names.map((name) => [name, readFileSync(join(root, source, name), 'utf8')]));
  if (process.argv[2] === '--check') {
    if (readFileSync(join(root, target), 'utf8') !== text) {
      console.error(`${target} is not what ${source} gives. Run: node tools/plugin-template.mjs`);
      process.exit(1);
    }
  } else {
    writeFileSync(join(root, target), text);
  }
}
