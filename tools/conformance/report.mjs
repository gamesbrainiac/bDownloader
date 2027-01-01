// conformance/report.json: one entry per judged pair. It is sorted and has no times, so that its
// diffs stay small.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { canonical } from './pairs.mjs';
import { CONTEXT, MODEL, QUESTIONS } from './questions.mjs';

export const REPORT = 'conformance/report.json';

export function keyOf(pair) {
  const text = JSON.stringify([MODEL, CONTEXT, QUESTIONS[pair.keyword], canonical(pair)]);
  return createHash('sha256').update(text).digest('hex');
}

// Map of key -> entry.
export function readReport(root) {
  const path = join(root, REPORT);
  if (!existsSync(path)) return new Map();
  const bad = () => new Error(`${REPORT} is damaged; restore it from git`);
  let entries;
  try { ({ entries } = JSON.parse(readFileSync(path, 'utf8'))); } catch { throw bad(); }
  if (!Array.isArray(entries)) throw bad();
  const out = new Map();
  for (const e of entries) {
    if (typeof e?.key !== 'string' || typeof e.score !== 'number' || out.has(e.key)) throw bad();
    out.set(e.key, e);
  }
  return out;
}

const order = (a, b) => {
  for (const field of ['function', 'step', 'keyword', 'key']) {
    if (a[field] !== b[field]) return a[field] < b[field] ? -1 : 1;
  }
  return 0;
};

export function writeReport(root, entries) {
  const path = join(root, REPORT);
  const sorted = [...entries].sort(order).map((e) => ({
    key: e.key, step: e.step, function: e.function, keyword: e.keyword, score: e.score, model: e.model,
  }));
  const text = `${JSON.stringify({ entries: sorted }, null, 2)}\n`;
  if (existsSync(path) && readFileSync(path, 'utf8') === text) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, text);
  renameSync(`${path}.tmp`, path);
}
