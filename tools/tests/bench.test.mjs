// The parts of bench/ that need no containers: its cases and its report.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ENTRIES, LOADS, NETWORKS, SAME, load } from '../../bench/cases.mjs';
import { compare, median, quantile, report } from '../../bench/report.mjs';
import { expected } from '../../bench/server.mjs';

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
  assert.deepEqual(same.map((e) => [e.app, e.settings, e.headful]), [['bdownloader', SAME, true], ['jdownloader', SAME, true], ['jdownloader', SAME, false]]);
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

test('bench: where packets are lost, few connections are expected to get only a part of the network, and many all of it', () => {
  assert.equal(expected(NETWORKS.slow, 8), 100);
  // 1448 bytes * sqrt(3/2) / (20 ms * sqrt(1%)) is 7.09 Mbit/s for each.
  assert.equal(expected(NETWORKS.lossy, 1).toFixed(2), '7.09');
  assert.equal(expected(NETWORKS.lossy, 8).toFixed(1), '56.7');
  assert.equal(expected(NETWORKS.lossy, 32), 100);
});

test('bench: the report says who had start pressed, what cannot be compared, and what a failed program said', () => {
  const machine = { kind: 'machine', limits: {}, processors: 4 };
  const killed = { kind: 'killed', network: 'slow', twice: 1e6, goes_on_s: 30.5, until_done_s: 2 };
  const shown = report([machine, { ...killed, entry: 'bdownloader', pressed: false }, { ...killed, entry: 'jdownloader', pressed: true },
    { kind: 'problem', network: 'slow', entry: 'jdownloader', why: 'not all files are there', found: { controller: 'IDLE' } }]);
  assert.match(shown, /\| bDownloader \| 1 \| [^|]+\| 0 of 1 \|/);
  assert.match(shown, /\| JDownloader, same connections \| 1 \| [^|]+\| 1 of 1 \|/);
  assert.match(shown, /## What is not the same/);
  assert.match(shown, /- slow, jdownloader: not all files are there\n\n {6}\{"controller":"IDLE"\}/);
});
