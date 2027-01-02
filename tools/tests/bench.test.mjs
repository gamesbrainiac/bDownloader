// The parts of bench/ that need no containers: its cases and its report.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ENTRIES, LOADS, NETWORKS, SAME, load } from '../../bench/cases.mjs';
import { compare, median, quantile, report } from '../../bench/report.mjs';
import { pictures } from '../../bench/pictures.mjs';
import { redact } from '../../bench/redact.mjs';
import { waitsAt, works } from '../../bench/windows.mjs';
import { expected } from '../../bench/server.mjs';
import { requestLines, tooFew, twice, untilQuiet } from '../../bench/rounds.mjs';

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

/** A server as `untilQuiet` sees it, on a clock that only it moves: `at(ms)` says what it shows then. */
const watched = (at) => {
  let ms = 0;
  let asked = 0;
  const hungUp = [];
  // Asking the server makes it send too, as its answer goes the same way as the files.
  return {
    hungUp, clock: () => ms, wait: async (n) => { ms += n; }, hangUp: async () => { hungUp.push(ms); },
    look: async () => { asked += 5000; return at(ms); }, sent: () => asked + at(ms).sent,
  };
};

test('bench: the links have been given when no connection is open and nothing new is asked for a moment', async () => {
  // A link check that goes on for 3 s, with its last request at 2 s.
  const server = watched((ms) => ({ open: ms < 3000 ? 1 : 0, requests: ms < 2000 ? 1 : 2, sent: Math.min(ms, 3000) * 100 }));
  const found = await untilQuiet(server);
  assert.ok(server.clock() >= 4000 && server.clock() < 4500, String(server.clock()));
  assert.deepEqual([found.hungUp, server.hungUp], [false, []]);
});

test('bench: a connection that is left open is ended, and a server that stays busy fails with what it was busy with', async () => {
  let ended = false;
  const held = watched(() => ({ open: ended ? 0 : 1, requests: 1, sent: 0 }));
  assert.equal((await untilQuiet({ ...held, hangUp: async () => { ended = true; } })).hungUp, true);
  let asked = 0;
  const busy = watched(() => ({ open: 0, requests: (asked += 1), sent: 0 }));
  await assert.rejects(untilQuiet(busy), /not quiet within 30 s.*0 connections open.*new requests/);
  assert.ok(busy.clock() >= 30_000 && busy.clock() < 31_000);
});

test('bench: a case that fails is tried once more, unless its program did not come up', async () => {
  const seen = [];
  const failed = (error, attempt) => seen.push([error.message, attempt]);
  let tries = 0;
  assert.equal(await twice(async () => {}, failed), 'measured');
  assert.equal(await twice(async () => { if ((tries += 1) === 1) throw new Error('once'); }, failed), 'repeated');
  assert.equal(await twice(async () => { throw new Error('always'); }, failed), 'missing');
  assert.equal(await twice(async () => { throw Object.assign(new Error('down'), { notUp: true }); }, failed), 'missing');
  assert.deepEqual(seen, [['once', 1], ['always', 1], ['always', 2], ['down', 1]]);
});

const cases = (outcomes, more = {}) => outcomes.map((outcome, n) => ({ kind: 'case', round: n + 1, network: 'slow', load: 'large', entry: 'jdownloader', outcome, ...more }));

test('bench: a run fails only if a case has too few rounds to say anything', () => {
  assert.deepEqual(tooFew(cases(['measured'])), []);
  assert.deepEqual(tooFew(cases(['repeated'])), []);
  assert.equal(tooFew(cases(['missing'])).length, 1);
  assert.deepEqual(tooFew(cases(['measured', 'missing', 'measured', 'measured', 'missing'])), []);
  assert.deepEqual(tooFew(cases(['measured', 'missing', 'measured', 'missing', 'missing'])),
    [{ network: 'slow', load: 'large', entry: 'jdownloader', good: 2, planned: 5, needed: 3 }]);
  assert.equal(tooFew([...cases(['measured']), ...cases(['missing'], { entry: 'bdownloader' })]).length, 1);
});

test('bench: the report says which rounds were repeated or are missing and why, and who asked for files before being told to', () => {
  const machine = { kind: 'machine', limits: {}, processors: 4 };
  const run = { kind: 'run', network: 'slow', load: 'large', state: 'repeated', entry: 'jdownloader', time_s: 2, cpu_s: 1 };
  const shown = report([machine, { ...run, early: true }, { ...run, early: false },
    { ...cases(['repeated'])[0], why: 'the log lacks one' }, { ...cases(['repeated', 'missing'])[1], why: 'the server sent too little' }, { kind: 'problem', round: 1, network: 'slow', load: 'large', entry: 'jdownloader', attempt: 1, why: 'the log lacks one' },
    { kind: 'problem', round: 2, network: 'slow', load: 'large', entry: 'jdownloader', attempt: 2, why: 'the server sent too little' },
    { kind: 'stopped', after: 6, wanted: 10 }]);
  assert.match(shown, /## Rounds repeated or missing/);
  assert.match(shown, /1 repeated, 1 missing/);
  assert.match(shown, /slow, large, JDownloader, same connections, round 1: repeated: the log lacks one/);
  assert.match(shown, /slow, large, JDownloader, same connections, round 2: missing: the server sent too little/);
  assert.match(shown, /Rounds 7 to 10 were not begun: they would not have ended in time/);
  assert.match(shown, /JDownloader, same connections asked for files before it was told to start, in 1 of 2 runs/);
  const killed = report([machine, { kind: 'killed', network: 'slow', entry: 'jdownloader', twice: 1, early: true }]);
  assert.match(killed, /JDownloader, same connections downloaded before it was told to start, in 1 of 1 kills/);
});

test('bench: the requests of a failed case are printed with their time, method, range, status and bytes, between what was done', () => {
  const answer = (begin, end, range) => ({ begin, end, bytes: 5, status: 206, how: '--', method: 'GET', path: '/run-1/files/5/a.bin', range });
  const lines = requestLines([answer(1500, 1600, '{bytes=0-4}'), answer(900, 950, '{}'), answer(100, 200, '{}')], 500, { 'told to start': 1000 });
  assert.deepEqual(lines, [
    '+0.400 s GET /run-1/files/5/a.bin {} 206, 5 bytes in 0.050 s, --',
    '+0.500 s told to start',
    '+1.000 s GET /run-1/files/5/a.bin {bytes=0-4} 206, 5 bytes in 0.100 s, --',
  ]);
});
