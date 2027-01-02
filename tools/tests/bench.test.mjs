// The parts of bench/ that need no containers: its cases and its report.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ENTRIES, LOADS, NETWORKS, SAME, load } from '../../bench/cases.mjs';
import { compare, median, quantile, report } from '../../bench/report.mjs';
import { pictures } from '../../bench/pictures.mjs';
import { redact } from '../../bench/redact.mjs';
import { waitsAt, works } from '../../bench/windows.mjs';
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
  const killed = { kind: 'killed', network: 'slow', twice: 1e6, goes_on_s: 30.5, until_done_s: 2, saved: { links: 1, bytes: 2e6 } };
  const shown = report([machine, { ...killed, entry: 'bdownloader', pressed: false }, { ...killed, entry: 'jdownloader', pressed: true },
    { kind: 'problem', network: 'slow', entry: 'jdownloader', why: 'not all files are there', found: { controller: 'IDLE' } }]);
  assert.match(shown, /\| bDownloader \| 1 \| [^|]+\| 1 [^|]+\| 2\.0 [^|]+\| 0 of 1 \|/);
  assert.match(shown, /\| JDownloader, same connections \| 1 \| [^|]+\| 1 [^|]+\| 2\.0 [^|]+\| 1 of 1 \|/);
  assert.match(shown, /## What is not the same/);
  assert.match(shown, /- slow, jdownloader: not all files are there\n\n {6}\{"controller":"IDLE"\}/);
});

test('bench: what a program printed loses what could name the machine or an installation, and keeps what explains', () => {
  const taken = ['10.1.0.4', '52.165.31.7', 'fe80::42:acff:fe12:2', '2001:db8:1:2:3:4:5:6', '3f2a9c1e-1111-2222-3333-444455556666',
    'a81f00de77bc91ff', 'Qm9ndXNUb2tlbjEyMzQ1Njc4OTA', 'someone@example.org', 'runner-host-7', '981234567'];
  for (const word of taken) assert.ok(!redact(`at ${word} then`, ['runner-host-7']).includes(word), word);
  assert.equal(redact('sessiontoken=abc123 deviceid: xy9'), 'sessiontoken=<removed> deviceid: <removed>');
  assert.equal(redact('GET http://files.test/a?sig=1 ok'), 'GET http://files.test/a?<removed> ok');
  const kept = 'java.awt.HeadlessException at org.jdownloader.gui.MainFrame 12:34:56 on 127.0.0.1:3128';
  assert.equal(redact(kept), kept);
});

test('bench: a picture that went through a log comes back as it was', () => {
  const bytes = Buffer.from(Array.from({ length: 500 }, (_, n) => n % 256));
  const lines = ['=== picture as-measured begin', ...bytes.toString('base64').match(/.{1,100}/g), '=== picture as-measured end'];
  const log = ['something', ...lines.map((line) => `job\tstep\t2027-01-02T00:00:00.1Z [as-measured] ${line}`), 'after'].join('\n');
  assert.deepEqual(pictures(log).get('as-measured'), bytes);
});

// The windows of run 53333927191, where every program waited at a question about the tray.
const window_ = (title, width, height, shown = true) => ({ title, width, height, shown });
const TRAY_ERROR = [window_('Error', 228, 78), window_('Content window', 228, 78)];

test('bench: a way without a window works when its API answers, and one with a window needs the window too', () => {
  const main = [window_('JDownloader 2', 1024, 728)];
  assert.equal(works('no-window', '200', []), true);
  assert.equal(works('no-window', 'ECONNREFUSED', []), false);
  assert.equal(works('as-measured', '200', main), true);
  assert.equal(works('as-measured', '200', []), false);
  assert.equal(works('as-measured', '200', TRAY_ERROR), false);
  assert.equal(works('as-measured', 'ECONNREFUSED', main), false);
});

test('bench: a question that a program waits at is named by the title of its window', () => {
  assert.equal(waitsAt(TRAY_ERROR), 'it shows the window "Error"');
  assert.equal(waitsAt([window_('JDownloader 2', 1024, 728), window_('stalonetray', 24, 24), window_('', 300, 200), window_('Hidden', 300, 200, false)]), '');
  assert.equal(waitsAt([window_('Update', 300, 90), window_('Error', 228, 78)]), 'it shows the windows "Update", "Error"');
});
