// The pages of the user guide. docker/guide/run runs its commands.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { commands, pages, problems } from '../guide.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));

// What is wrong with a guide of these pages, without the folder's name.
function wrong(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'guide-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'docs/guide'), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, 'docs/guide', name), text);
  return pages(dir).flatMap((page) => problems(dir, page)).map((problem) => problem.replace('docs/guide/', ''));
}

test('the guide has no broken link, picture or block, and runs every command that it names', () => {
  assert.ok(pages(root).length > 1);
  assert.deepEqual(pages(root).flatMap((page) => problems(root, page)), []);
});

test('each line of an sh block is a command, and a text block straight after it is what the last one prints', () => {
  const page = '# A\n```sh\napp one\n\napp two\n```\n```text\n1\n2\n```\n\n```sh\napp three\n```\n\n```text\nnot its output\n```\n';
  assert.deepEqual(commands(page), [
    { command: 'app one', line: 3 },
    { command: 'app two', line: 5, prints: '1\n2\n' },
    { command: 'app three', line: 13 },
  ]);
});

test('a command that is not run is found', (t) => {
  const page = 'Type `bdownloader status` or `bdownloader fly`.\n```sh\nbdownloader status\n```\n```\nbdownloader list\n```\n';
  assert.deepEqual(wrong(t, { 'a.md': page }), [
    'a.md:5: mark the block as sh, which is run, or as text',
    'a.md:1: no sh block has `bdownloader fly`',
  ]);
});

test('a block without an end is found', (t) => {
  assert.deepEqual(wrong(t, { 'a.md': 'x\n```sh\nbdownloader list\n' }), ['a.md:2: the block has no end']);
});

test('a link, a heading and a picture that are not there are found', (t) => {
  const page = '[b](b.md#web-pages-clicknload) [b](b.md#no)\n[c](c.md) [web](https://example.org/x)\n<img src="p.png">\n';
  assert.deepEqual(wrong(t, { 'a.md': page, 'b.md': "## Web pages: Click'n'Load\n" }), [
    'a.md:1: no heading for b.md#no',
    'a.md:2: there is no c.md',
    'a.md:3: there is no p.png',
  ]);
});
