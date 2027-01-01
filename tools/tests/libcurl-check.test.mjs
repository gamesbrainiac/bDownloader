import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const script = join(repo, 'tools', 'libcurl-check.mjs');
const sample = join(repo, 'tools', 'tests', 'fixtures', 'curl-vulns.pm');
const work = mkdtempSync(join(tmpdir(), 'libcurl-check-'));
after(() => rmSync(work, { recursive: true, force: true }));

// The release check as a release is prepared, with a list from a file instead of the network.
const check = (version, data) =>
  spawnSync(process.execPath, [script, '--version', version, '--data', data], { encoding: 'utf8' });

const written = (name, text) => {
  const path = join(work, name);
  writeFileSync(path, text);
  return path;
};

test('[distribution] Known security problem in libcurl', () => {
  // GIVEN a libcurl version with a known serious security problem: the sample rates it high for 8.22.0.
  const version = '8.22.0';
  const known = readFileSync(sample, 'utf8').split('\n').find((line) => line.includes('CVE-2026-92392.html'));
  assert.ok(known.includes('|8.12.0|8.22.0|HTTP/2 upload Use-After-Free|') && known.includes('|high|'));

  // WHEN a release is prepared
  const run = check(version, sample);

  // THEN it is refused, and the problem is named
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stderr, /release refused/);
  assert.match(run.stderr, /CVE-2026-92392 \(high\): HTTP\/2 upload Use-After-Free/);
});

test('a version after every listed problem passes', () => {
  const run = check('8.24.0', sample);
  assert.equal(run.status, 0, run.stderr);
});

test('the first and last vulnerable versions both count', () => {
  assert.equal(check('8.12.0', sample).status, 1);
  assert.equal(check('8.22.0', sample).status, 1);
  assert.match(check('8.23.0', sample).stderr, /CVE-2026-111954 \(medium\)/);
  assert.doesNotMatch(check('8.23.0', sample).stderr, /CVE-2026-92392/);
});

test('a low problem is listed and does not stop a release', () => {
  // 8.23.0 has the low CVE-2026-125700 and the medium CVE-2026-111954. Without the medium one it passes.
  const lines = readFileSync(sample, 'utf8').split('\n').filter((line) => !line.includes('111954'));
  const run = check('8.23.0', written('low.pm', lines.join('\n')));
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /CVE-2026-125700 \(low\)/);
});

test('without data there is no release', () => {
  const good = readFileSync(sample, 'utf8');
  const cases = {
    missing: join(work, 'nothing.pm'),
    empty: written('empty.pm', ''),
    noEntries: written('no-entries.pm', '@vuln = (\n    );\n'),
    cutOff: written('cut.pm', good.slice(0, good.indexOf('    );'))),
    page: written('page.pm', '<html>Not Found</html>\n'),
    badLine: written('bad.pm', good.replace('|8.12.0|8.22.0|', '|8.12.0|soon|')),
    otherFields: written('fields.pm', good.replace('|HTTP/2|USE_AFTER_FREE|both|high|', '|HTTP/2|high|')),
  };
  for (const [name, data] of Object.entries(cases)) {
    const run = check('8.24.0', data);
    assert.equal(run.status, 2, `${name}: ${run.stdout}${run.stderr}`);
    assert.match(run.stderr, /release refused/, name);
  }
  assert.equal(check('newest', sample).status, 2);
});

test('a severity that is not known counts as serious', () => {
  const odd = readFileSync(sample, 'utf8').replace('|both|high|https://hackerone.com/reports/4030333', '|both|severe|');
  assert.equal(check('8.20.0', written('odd.pm', odd)).status, 1);
});

test('the version checked by default is the one that is built', () => {
  const pin = /^CURL_VERSION=(.+)$/m.exec(readFileSync(join(repo, 'packaging', 'libcurl', 'pin.sh'), 'utf8'))[1];
  const run = spawnSync(process.execPath, [script, '--data', sample], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.ok(run.stdout.includes(`libcurl ${pin}`), run.stdout);
});
