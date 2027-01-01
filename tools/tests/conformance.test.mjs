// Runs the command against a copy of the cart fixture and a local fake of Jev's API.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, '../../scripts/conformance');
const KEY = 'fake-key-for-tests';
const PAIRS = 22;

// `answer(question, n)` gives a score, or { status, headers } for the n-th request.
async function setup(t, answer = () => 0.92) {
  const root = mkdtempSync(join(tmpdir(), 'conformance-'));
  cpSync(join(here, 'fixtures/conformance/cart'), root, { recursive: true });
  const requests = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const request = { url: req.url, key: req.headers.authorization, body: JSON.parse(body), at: Date.now() };
      requests.push(request);
      const answers = {};
      for (const [id, question] of Object.entries(request.body.questions)) {
        const got = answer(question.instructions, requests.length);
        if (typeof got === 'object') {
          res.writeHead(got.status, got.headers).end(`{"detail":"${request.key}"}`);
          return;
        }
        answers[id] = { type: 'noul', noul: got };
      }
      res.end(JSON.stringify({ model: 'jev-fake', answers }));
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });

  const url = `http://127.0.0.1:${server.address().port}`;
  const run = (args = [], env = {}) => new Promise((done) => {
    const child = spawn(script, ['--root', root, ...args], {
      env: { PATH: process.env.PATH, TYPESAFE_API_KEY: KEY, TYPESAFE_BASE_URL: url, ...env },
    });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.on('close', (code) => {
      assert.ok(!output.includes(KEY), 'the key was printed');
      done({ code, output });
    });
  });
  const file = (path) => join(root, path);
  const report = () => JSON.parse(readFileSync(file('conformance/report.json'), 'utf8')).entries;
  const edit = (path, from, to) => {
    const text = readFileSync(file(path), 'utf8');
    assert.ok(text.includes(from), from);
    writeFileSync(file(path), text.replace(from, to));
  };
  const sent = () => requests.flatMap((r) => Object.values(r.body.questions).map((q) => q.instructions));
  // A judged report, and no record of the requests that made it.
  const judged = async () => {
    assert.equal((await run()).code, 0);
    requests.length = 0;
  };
  return { root, requests, run, report, edit, file, sent, judged };
}

const NO_KEY = { TYPESAFE_API_KEY: '' };

test('[step-conformance] Matching step', async (t) => {
  const s = await setup(t);
  const { code, output } = await s.run();
  assert.equal(code, 0, output);
  assert.match(output, /22 steps/);
  assert.equal(s.sent().length, PAIRS);
  assert.equal(s.requests[0].url, '/v1/systemone');
  assert.equal(s.requests[0].key, `Bearer ${KEY}`);
  assert.ok(s.requests.every((r) => r.body.model === 'jev-1.14.0'));
  const entries = s.report();
  assert.equal(entries.length, PAIRS);
  assert.deepEqual(Object.keys(entries[0]), ['key', 'step', 'function', 'keyword', 'score', 'model']);
  assert.match(entries[0].key, /^[0-9a-f]{64}$/);
  assert.equal(entries[0].model, 'jev-fake');
  assert.deepEqual(entries.map((e) => e.function), entries.map((e) => e.function).sort());
});

const remove = (q) => q.step === 'I remove the "tea"';

test('[step-conformance] Step that does not match', async (t) => {
  const s = await setup(t, (q) => (remove(q) ? 0.02 : 0.92));
  const { code, output } = await s.run();
  assert.equal(code, 1, output);
  assert.match(output, /fail 0\.02 when "I remove the "tea"" -> cart\.steps\.remove at steps\/cart\.blood:\d+/);
  assert.equal(s.report().length, PAIRS);
});

test('[step-conformance] Score on the limit', async (t) => {
  const s = await setup(t, (q) => (remove(q) ? 0.5 : 0.5000001));
  const { code, output } = await s.run();
  assert.equal(code, 1, output);
  assert.match(output, /1 at or below 0\.5/);
});

test('[step-conformance] All failures are shown', async (t) => {
  const scores = {
    'I remove the "tea"': 0.5,
    'I print the receipt': 0.1,
    'the cart has 1 item': 0.3,
  };
  const s = await setup(t, (q) => scores[q.step] ?? 0.92);
  const { code, output } = await s.run();
  assert.equal(code, 1, output);
  assert.deepEqual([...output.matchAll(/^fail (\S+)/gm)].map((m) => m[1]), ['0.1', '0.3', '0.5']);
});

test('[step-conformance] Nothing changed', async (t) => {
  const s = await setup(t);
  await s.judged();
  const before = readFileSync(s.file('conformance/report.json'), 'utf8');
  const { code, output } = await s.run([], NO_KEY);
  assert.equal(code, 0, output);
  assert.equal(s.requests.length, 0);
  assert.equal(readFileSync(s.file('conformance/report.json'), 'utf8'), before);
});

test('[step-conformance] Step code changed', async (t) => {
  const s = await setup(t);
  await s.judged();
  s.edit('steps/cart.blood', 'w.cart.total() <= limit', 'w.cart.total() < limit');
  assert.equal((await s.run()).code, 0);
  assert.deepEqual(s.sent().map((q) => q.step), ['the total is at most int(0, 100000) pence']);
  assert.equal(s.report().length, PAIRS);
});

test('[step-conformance] Helper changed', async (t) => {
  const s = await setup(t);
  await s.judged();
  const source = readFileSync(s.file('steps/cart.blood'), 'utf8');
  const body = source.indexOf('{', source.indexOf('fn pence('));
  writeFileSync(s.file('steps/cart.blood'), `${source.slice(0, body + 1)}\n    let unused = 0\n${source.slice(body + 1)}`);
  assert.equal((await s.run()).code, 0);
  const functions = new Set(s.sent().map((q) => /fn (\w+)/.exec(q.code)[1]));
  assert.deepEqual([...functions].sort(), ['add', 'these_items', 'total_is']);
  assert.ok(s.sent().every((q) => q.helpers.some((h) => h.includes('let unused = 0'))));
});

const withExtra = (s, entry) => writeFileSync(s.file('conformance/report.json'),
  JSON.stringify({ entries: [...s.report(), entry] }));

test('[step-conformance] Removed step', async (t) => {
  const s = await setup(t);
  await s.judged();
  withExtra(s, { key: '0'.repeat(64), step: 'gone', function: 'a.gone', keyword: 'then', score: 0.9, model: 'm' });
  assert.equal((await s.run([], NO_KEY)).code, 0);
  assert.equal(s.report().length, PAIRS);
  assert.ok(!s.report().some((e) => e.step === 'gone'));
  assert.equal(s.requests.length, 0);
});

test('[step-conformance] Complete report offline', async (t) => {
  const s = await setup(t);
  await s.judged();
  // An address that is refused shows that offline mode does not even read it.
  const { code, output } = await s.run(['--offline'], { ...NO_KEY, TYPESAFE_BASE_URL: 'http://example.invalid' });
  assert.equal(code, 0, output);
  assert.equal(s.requests.length, 0);
});

test('[step-conformance] Missing pair offline', async (t) => {
  const s = await setup(t);
  await s.judged();
  s.edit('steps/cart.blood', 'w.cart.total() <= limit', 'w.cart.total() < limit');
  const before = s.report();
  const { code, output } = await s.run(['--offline']);
  assert.equal(code, 1, output);
  assert.match(output, /missing then "the total is at most/);
  assert.match(output, /run scripts\/conformance to update the report/);
  assert.equal(s.requests.length, 0);
  assert.deepEqual(s.report(), before);
});

test('[step-conformance] Edited score', async (t) => {
  const s = await setup(t);
  await s.judged();
  s.edit('conformance/report.json', '0.92', '0.4');
  const { code, output } = await s.run(['--offline'], NO_KEY);
  assert.equal(code, 1, output);
  assert.match(output, /fail 0\.4 /);
});

test('[step-conformance] Missing key', async (t) => {
  const s = await setup(t);
  const { code, output } = await s.run([], NO_KEY);
  assert.equal(code, 2, output);
  assert.match(output, /TYPESAFE_API_KEY/);
  assert.equal(s.requests.length, 0);
});

test('[step-conformance] Rejected key', async (t) => {
  // The fake puts the authorization header in its body; setup asserts that it is not printed.
  const s = await setup(t, () => ({ status: 401 }));
  const { code, output } = await s.run();
  assert.equal(code, 2, output);
  assert.match(output, /rejected/);
  assert.equal(s.requests.length, 1);
});

test('[step-conformance] Rate limit', async (t) => {
  const s = await setup(t, (q, n) => (n === 1 ? { status: 429, headers: { 'retry-after': '1' } } : 0.92));
  const { code, output } = await s.run();
  assert.equal(code, 0, output);
  assert.deepEqual(s.requests[1].body, s.requests[0].body);
  assert.ok(s.requests[1].at - s.requests[0].at >= 900);
});

test('[step-conformance] Service down', async (t) => {
  let down = false;
  const s = await setup(t, () => (down ? { status: 503, headers: { 'retry-after': '0' } } : 0.92));
  await s.judged();
  s.edit('steps/cart.blood', 'w.cart.total() <= limit', 'w.cart.total() < limit');
  const before = readFileSync(s.file('conformance/report.json'), 'utf8');
  down = true;
  const { code, output } = await s.run();
  assert.equal(code, 2, output);
  assert.match(output, /503/);
  assert.equal(s.requests.length, 5);
  assert.equal(readFileSync(s.file('conformance/report.json'), 'utf8'), before);
});

test('only 127.0.0.1 and the official host may be the base URL', async (t) => {
  const s = await setup(t);
  for (const url of ['http://example.com', 'https://api.typesafe.ai.example.com', 'http://localhost:1',
    'http://api.typesafe.ai', 'http://127.0.0.1@example.com', 'nonsense']) {
    const { code, output } = await s.run([], { TYPESAFE_BASE_URL: url });
    assert.equal(code, 2, `${url}: ${output}`);
    assert.match(output, /TYPESAFE_BASE_URL/);
  }
});

test('an answer without a probability and a usage error both exit 2', async (t) => {
  const s = await setup(t, () => 7);
  assert.equal((await s.run()).code, 2);
  assert.equal((await s.run(['--nope'])).code, 2);
});

test('a repository without pairs passes', async (t) => {
  const s = await setup(t);
  for (const path of ['features', 'steps', 'haemo_gen']) rmSync(s.file(path), { recursive: true });
  const { code, output } = await s.run([], NO_KEY);
  assert.equal(code, 0, output);
  assert.match(output, /0 steps/);
});
