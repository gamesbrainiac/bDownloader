import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const tool = fileURLToPath(new URL('../trace.mjs', import.meta.url));
const fixture = (name) => fileURLToPath(new URL(`fixtures/trace/${name}`, import.meta.url));

function trace(name, ...args) {
  const run = spawnSync(process.execPath, [tool, '--root', fixture(name), ...args], { encoding: 'utf8' });
  return { status: run.status, out: run.stdout, err: run.stderr };
}

test('[dev-workflow] Scenario without a test', () => {
  const run = trace('unfinished', '--strict', 'one');
  assert.equal(run.status, 1);
  assert.match(run.err, /spec\.md:5: untested scenario cap: Not done/);
  assert.doesNotMatch(run.err, /cap: Done|Archived/);
});

test('[dev-workflow] Test without a scenario', () => {
  const run = trace('orphan');
  assert.equal(run.status, 1);
  assert.match(run.err, /features\/cap\/a\.feature:13: test without a scenario cap: Unknown/);
  assert.match(run.err, /2 of 2 scenarios tested, 1 failure/);
});

test('[dev-workflow] Unfinished phase', () => {
  const short = trace('unfinished');
  assert.equal(short.status, 0, short.err);
  assert.match(short.out, /pending one: 1 untested/);
  assert.doesNotMatch(short.out, /Not done/);

  const long = trace('unfinished', '--verbose');
  assert.equal(long.status, 0, long.err);
  assert.match(long.out, /cap: Not done/);
});

test('[dev-workflow] Duplicate scenario name', () => {
  const run = trace('duplicate');
  assert.equal(run.status, 1);
  assert.match(
    run.err,
    /changes\/one\/specs\/cap\/spec\.md:3: duplicate scenario cap: Twice \(also at openspec\/specs\/cap\/spec\.md:2\)/,
  );
  assert.match(run.err, /a\.feature:4: duplicate test cap: Twice \(also at features\/cap\/a\.feature:3\)/);
});

test('a change that is not strict leaves the main spec in force', () => {
  const run = trace('delta');
  assert.equal(run.status, 0, run.err);
  assert.match(run.out, /pending one: 1 untested/);
});

test('a strict change applies its MODIFIED and REMOVED sections', () => {
  const run = trace('delta', '--strict', 'one');
  assert.equal(run.status, 1);
  assert.match(run.err, /untested scenario cap: New/);
  assert.match(run.err, /a\.feature:4: test without a scenario cap: Dropped/);
  assert.match(run.err, /a\.feature:5: test without a scenario cap: Retired/);
  assert.doesNotMatch(run.err, /cap: Kept|duplicate/);
});

test('Node test titles count, but skipped and commented-out ones do not', () => {
  const run = trace('node');
  assert.equal(run.status, 1);
  assert.match(run.err, /untested scenario cap: Skipped/);
  assert.match(run.err, /2 of 3 scenarios tested, 1 failure/);
});

test('tests that do not run do not count', () => {
  const run = trace('idle');
  assert.equal(run.status, 1);
  for (const name of ['Skipped tag', 'Unfinished tag', 'In a skipped rule', 'Skip option', 'Todo option']) {
    assert.match(run.err, new RegExp(`untested scenario cap: ${name}`));
  }
  assert.match(run.err, /1 of 6 scenarios tested, 5 failure/);
});

test('usage errors exit 2', () => {
  assert.equal(trace('unfinished', '--strict', 'nope').status, 2);
  assert.equal(trace('unfinished', '--strict', 'archive').status, 2);
  assert.equal(trace('unfinished', '--bogus').status, 2);
  assert.equal(trace('unfinished', 'extra').status, 2);
  assert.equal(trace('no-such-root').status, 2);
});
