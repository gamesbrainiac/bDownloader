// Makes the pictures that a run of `./run --only-start` printed into its log: node pictures.mjs LOG FOLDER
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The pictures in `log`, by name. Each line may begin with what GitHub writes before it, and the name of its way. */
export function pictures(log) {
  const found = new Map();
  let name;
  let data = '';
  for (const line of log.split('\n')) {
    const text = line.trimEnd().replace(/^.*?\[[a-z-]+\] /, '');
    const mark = /^=== picture ([a-z-]+) (begin|end)$/.exec(text);
    if (mark?.[2] === 'begin') [name, data] = [mark[1], ''];
    else if (mark && name === mark[1]) { found.set(name, Buffer.from(data, 'base64')); name = undefined; }
    else if (name) data += text;
  }
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [log, folder] = process.argv.slice(2);
  mkdirSync(folder, { recursive: true });
  for (const [name, bytes] of pictures(readFileSync(log, 'utf8'))) {
    writeFileSync(join(folder, `${name}.png`), bytes);
    console.log(join(folder, `${name}.png`));
  }
}
