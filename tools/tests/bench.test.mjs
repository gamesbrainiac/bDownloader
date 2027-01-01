// The parts of bench/ that need no containers: its cases and its report.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ENTRIES, LOADS, NETWORKS, SAME, load } from '../../bench/cases.mjs';
import { compare, median, quantile, report } from '../../bench/report.mjs';

test('bench: every load has files with names of their own, and both apps get the same settings', () => {
  for (const network of Object.keys(NETWORKS)) {
    for (const kind of LOADS) {
      for (const quick of [false, true]) {
        const files = load(kind, network, quick);
        assert.ok(files.length > 0 && files.every((f) => Number.isInteger(f.size) && f.size > 0), `${kind} ${network}`);
        assert.equal(new Set(files.map((f) => f.name)).size, files.length);
      }
    }
  }
  assert.deepEqual(load('large', 'fast', false).map((f) => f.size), [5_000_000_000]);
  assert.equal(load('small', 'slow', false).length, 1000);
  const same = ENTRIES.filter((e) => e.settings);
  assert.deepEqual(same.map((e) => [e.app, e.settings]), [['bdownloader', SAME], ['jdownloader', SAME]]);
});

test('bench: medians and the middle half', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(quantile([1, 2, 3, 4, 5], 0.25), 2);
});

test('bench: an app needs less only if the middle halves do not overlap, and either app can win', () => {
  const names = ['ours', 'theirs'];
  assert.equal(compare([1, 1, 1.1], [2, 2, 2.1], names), 'ours needs less: 50%');
  assert.equal(compare([2, 2, 2.1], [1, 1, 1.1], names), 'theirs needs less: 50%');
  assert.equal(compare([1, 2, 3], [2, 3, 4], names), 'no clear difference');
  assert.match(compare([1], [2], names), /too few runs/);
});

test('bench: the report says that a stand-in or a quick run means nothing, and names every problem', () => {
  const machine = { kind: 'machine', limits: {}, processors: 4 };
  const run = { kind: 'run', network: 'fast', load: 'large', state: 'cold', entry: 'jdownloader', time_s: 2, cpu_s: 1 };
  const shown = report([{ ...machine, standin: true, quick: true }, run, { kind: 'problem', round: 1, network: 'slow', why: 'it broke' }]);
  assert.match(shown, /had no JDownloader/);
  assert.match(shown, /quick run/);
  assert.match(shown, /stand-in, same connections \| 1 \| 2\.00/);
  assert.doesNotMatch(shown, /\| JDownloader/);
  assert.match(shown, /- 1, slow: it broke/);
  const real = report([machine, run]);
  assert.match(real, /JDownloader, same connections/);
  assert.match(real, /Fewer than 10 rounds/);
  assert.doesNotMatch(real, /stand-in/);
});
