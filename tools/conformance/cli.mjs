// Checks with Jev that every Gherkin step matches its code.
// Usage: scripts/conformance [--offline] [--root <dir>]
// Exit 0 = every pair passes, 1 = a pair fails or is missing, 2 = cannot tell.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { judge } from './jev.mjs';
import { collectPairs } from './pairs.mjs';
import { LIMIT } from './questions.mjs';
import { keyOf, readReport, writeReport } from './report.mjs';

const USAGE = 'usage: scripts/conformance [--offline] [--root <dir>]';

async function main() {
  let options;
  try {
    ({ values: options } = parseArgs({
      options: {
        offline: { type: 'boolean', default: false },
        root: { type: 'string', default: fileURLToPath(new URL('../..', import.meta.url)) },
      },
    }));
  } catch (error) {
    throw new Error(`${error.message}\n${USAGE}`);
  }
  const { root, offline } = options;

  const pairs = collectPairs(root).map((pair) => ({ ...pair, key: keyOf(pair) }));
  const report = readReport(root);
  const missing = pairs.filter((p) => !report.has(p.key));

  if (!offline) {
    if (missing.length) {
      const answers = await judge(missing);
      missing.forEach((p, i) => {
        const { key, step, keyword } = p;
        report.set(key, { key, step, function: p.function, keyword, ...answers[i] });
      });
    }
    // Only the pairs that exist now stay. Nothing is written if judging failed.
    writeReport(root, pairs.map((p) => report.get(p.key)));
  }

  const judged = pairs.filter((p) => report.has(p.key));
  const failed = judged
    .map((p) => ({ ...p, score: report.get(p.key).score }))
    .filter((p) => !(p.score > LIMIT))
    .sort((a, b) => a.score - b.score || (a.function < b.function ? -1 : 1));
  const name = (p) => `${p.keyword} "${p.step}" -> ${p.function} at ${p.file}:${p.fnLine} (${p.feature}:${p.line})`;

  for (const p of failed) console.error(`fail ${p.score} ${name(p)}`);
  const unjudged = offline ? missing : [];
  for (const p of unjudged) console.error(`missing ${name(p)}`);
  if (unjudged.length) console.error('Set TYPESAFE_API_KEY and run scripts/conformance to update the report.');

  const summary = `conformance: ${pairs.length} steps`;
  if (failed.length || unjudged.length) {
    console.error(`${summary}, ${failed.length} at or below ${LIMIT}, ${unjudged.length} not judged`);
    return 1;
  }
  const sent = offline ? 0 : missing.length;
  console.log(`${summary}, all above ${LIMIT}, ${sent} sent`);
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`conformance: ${error.message}`);
  process.exitCode = 2;
}
