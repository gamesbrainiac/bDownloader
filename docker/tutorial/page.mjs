#!/usr/bin/env node
// Turns docs/plugins/tutorial.md into what its reader does, for ./run:
//
//   node page.mjs PAGE OUT
//
//   OUT/tutorial.sh       the commands of the page in order, and where the reader changes the two files
//   OUT/lib.blood         the code that goes into lib.blood, in the order of the page
//   OUT/lib_tests.blood   the same for lib_tests.blood
//   OUT/failure.txt       what the page shows of a failed test
//
// A kind of block that is not known here is an error, so that no part of the page is passed over.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [page, out] = process.argv.slice(2);
const files = { 'lib.blood': [], 'lib_tests.blood': [] };
const shown = [];
const script = [];
let changes = 0;
const lines = readFileSync(page, 'utf8').split('\n');
for (let i = 0; i < lines.length; i++) {
  if (!lines[i].startsWith('```')) continue;
  const [language, before] = [lines[i].slice(3), lines[i - 1]];
  const code = [];
  while (lines[++i] !== '```') {
    if (i >= lines.length) throw new Error('a block has no end');
    code.push(lines[i]);
  }
  if (language === 'sh') {
    // The reader writes the code before the next command.
    if (changes > 0) script.push('change');
    changes = 0;
    for (const line of code) script.push(`say ${JSON.stringify(line).replaceAll('$', '\\$')}`, line);
  } else if (language === 'blood') {
    const name = /^<!-- example: examples\/fakehost\/(\w+\.blood) -->$/.exec(before)?.[1];
    if (!files[name]) throw new Error(`line ${i}: the code is for no file of the plugin`);
    files[name].push(code.join('\n'));
    changes++;
  } else if (language === 'text') {
    shown.push(code.join('\n'));
  } else {
    throw new Error(`line ${i}: a block of ${language || 'nothing'}`);
  }
}
if (changes > 0) throw new Error('no command comes after the last code');
if (shown.length !== 1) throw new Error(`${shown.length} blocks of output, and one is checked`);
for (const [name, parts] of Object.entries(files)) writeFileSync(join(out, name), `\n${parts.join('\n\n')}\n`);
writeFileSync(join(out, 'failure.txt'), `${shown[0]}\n`);
writeFileSync(join(out, 'tutorial.sh'), `${script.join('\n')}\n`);
