// The code in the pages for authors of plugins is taken from packages that are built and tested.
//
//   problems(root, page) -> [str]    what is wrong with the code of this page, each with its line
//   packages(root, page) -> [str]    the folders of the packages that the page takes code from
//
// Each block of Blood code has a line before it that says which file it is from:
//
//   <!-- example: examples/fakehost/lib.blood -->
//
// The block must be in that file, line for line. Only the indentation of the whole block may differ.
// Other blocks are commands (sh) or output (text).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const SOURCE = /^<!-- example: (examples\/[a-z0-9_]+\/[a-z0-9_]+\.blood) -->$/;
const OTHER = ['sh', 'text'];

function blocks(root, page) {
  const lines = readFileSync(join(root, page), 'utf8').split('\n');
  const found = [];
  for (let i = 0; i < lines.length; i++) {
    const open = /^\s*(`{3,}|~{3,})\s*(.*)$/.exec(lines[i]);
    if (!open) continue;
    const start = i;
    while (++i < lines.length && lines[i].trim() !== open[1]);
    found.push({
      at: `${page}:${start + 1}`,
      language: open[2].trim(),
      source: SOURCE.exec(lines[start - 1] ?? '')?.[1],
      code: lines.slice(start + 1, i),
      closed: i < lines.length,
    });
  }
  return found;
}

// The lines without the indentation that all of them have.
function flat(lines) {
  const depth = Math.min(...lines.filter((line) => line.trim()).map((line) => /^ */.exec(line)[0].length));
  return lines.map((line) => line.slice(depth).trimEnd()).join('\n');
}

function holds(text, code) {
  const lines = text.split('\n');
  const wanted = flat(code);
  for (let i = 0; i + code.length <= lines.length; i++) {
    if (flat(lines.slice(i, i + code.length)) === wanted) return true;
  }
  return false;
}

export function problems(root, page) {
  const found = blocks(root, page);
  const out = [];
  for (const { at, language, source, code, closed } of found) {
    if (!closed) out.push(`${at}: the block has no end`);
    else if (!code.some((line) => line.trim())) out.push(`${at}: the block is empty`);
    else if (language === 'blood' && !source) out.push(`${at}: no line before it says which file the code is from`);
    else if (language === 'blood' && !existsSync(join(root, source))) out.push(`${at}: there is no ${source}`);
    else if (language === 'blood' && !holds(readFileSync(join(root, source), 'utf8'), code)) {
      out.push(`${at}: this code is not in ${source}`);
    } else if (language !== 'blood' && !OTHER.includes(language)) {
      out.push(`${at}: "${language}" is not one of blood, ${OTHER.join(', ')}`);
    }
  }
  return out;
}

export function packages(root, page) {
  return [...new Set(blocks(root, page).filter((b) => b.source).map((b) => dirname(b.source)))].sort();
}
