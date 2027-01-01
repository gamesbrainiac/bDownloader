import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkBranchPush,
  checkConcurrency,
  checkKnownActions,
  checkPinned,
  checkWorkflowFile,
  checkWorkflows,
  topLevel,
  children,
} from '../workflows.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SHA = '3d3c42e5aac5ba805825da76410c181273ba90b1';

const verifyYml = readFileSync(join(repo, '.github', 'workflows', 'verify.yml'), 'utf8');
const macosYml = readFileSync(join(repo, '.github', 'workflows', 'macos.yml'), 'utf8');

const branchPush = `on:
  push:
    branches: [main]
jobs:
  a:
    runs-on: ubuntu-24.04
`;

const bareBranchPush = `on:
  push:
jobs:
  a:
    runs-on: ubuntu-24.04
`;

test('[dev-workflow] Branch push', () => {
  assert.ok(checkBranchPush('x.yml', branchPush).length > 0);
  assert.ok(checkBranchPush('x.yml', bareBranchPush).length > 0);
  assert.deepEqual(checkBranchPush('verify.yml', verifyYml), []);
  assert.deepEqual(checkBranchPush('macos.yml', macosYml), []);
});

test('[dev-workflow] Pinned actions', () => {
  const unpinned = 'steps:\n  - uses: actions/checkout@v7\n';
  const failures = checkPinned('x.yml', unpinned);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /actions\/checkout@v7/);
  assert.deepEqual(checkPinned('x.yml', `steps:\n  - uses: actions/checkout@${SHA} # v7.0.1\n`), []);
  assert.deepEqual(checkPinned('x.yml', 'steps:\n  - uses: ./local-action\n'), []);
  assert.deepEqual(checkPinned('verify.yml', verifyYml), []);
  assert.deepEqual(checkPinned('macos.yml', macosYml), []);
});

test('[dev-workflow] Superseded run', () => {
  assert.deepEqual(checkConcurrency('verify.yml', verifyYml), []);
  const noCancel = 'concurrency:\n  group: g\n  cancel-in-progress: false\n';
  assert.equal(checkConcurrency('verify.yml', noCancel).length, 1);
  assert.equal(checkConcurrency('verify.yml', 'jobs:\n  a:\n    runs-on: x\n').length, 1);
});

test('verify.yml has every required setting', () => {
  assert.deepEqual(checkWorkflowFile('verify.yml', verifyYml), []);
});

test('macos.yml runs only on release tags and by hand', () => {
  assert.deepEqual(checkWorkflowFile('macos.yml', macosYml), []);
  const onEveryPush = macosYml.replace("    tags:\n      - 'v*'\n", '');
  assert.ok(checkWorkflowFile('macos.yml', onEveryPush).length > 0);
});

test('verify.yml fails when it is not limited to main', () => {
  const wrong = verifyYml.replace('branches: [main]', 'branches: [develop]');
  assert.ok(checkWorkflowFile('verify.yml', wrong).some((f) => /not limited to main/.test(f)));
});

test('verify.yml fails when it uses secrets', () => {
  const leaky = verifyYml.replace('run: ./scripts/verify --docker', 'run: ./scripts/verify --docker\n        env:\n          K: ${{ secrets.KEY }}');
  assert.ok(checkWorkflowFile('verify.yml', leaky).some((f) => /secrets/.test(f)));
});

test('unit: topLevel and children read nested keys', () => {
  const sections = topLevel('a:\n  b: 1\n  c:\n    d: x\n');
  assert.deepEqual(Object.keys(children(sections.a.lines)), ['b', 'c']);
});

test('unit: a commented-out push does not count', () => {
  const text = 'on:\n  # push:\n  #   branches: [x]\n  workflow_dispatch:\njobs:\n  a:\n    runs-on: ubuntu-24.04\n';
  assert.deepEqual(checkBranchPush('x.yml', text), []);
});

test('unit: missing workflow files are reported', () => {
  const result = checkWorkflows(join(repo, 'does-not-exist'));
  assert.ok(result.failures.length > 0);
});

test('the real repository passes', () => {
  assert.deepEqual(checkWorkflows(repo).failures, []);
});

const read = (name) => readFileSync(join(repo, '.github', 'workflows', name), 'utf8');
const failing = (name, text, pattern) =>
  assert.ok(checkWorkflowFile(name, text).some((f) => pattern.test(f)), `${name}: expected ${pattern}`);
// Replaces text that must be there, so that a broken fixture cannot pass by changing nothing.
const edit = (text, from, to) => {
  assert.ok(text.includes(from), `fixture text not found: ${from}`);
  return text.replace(from, to);
};

test('[distribution] Installers are not published by CI', () => {
  const yml = read('installers.yml');
  assert.deepEqual(checkWorkflowFile('installers.yml', yml), []);
  const on = 'on:\n';
  failing('installers.yml', edit(yml, on, 'on:\n  pull_request:\n'), /unexpected trigger pull_request/);
  failing('installers.yml', edit(yml, on, 'on:\n  schedule:\n'), /unexpected trigger schedule/);
  failing('installers.yml', edit(yml, "      - 'v*'\n", "      - '*'\n"), /tags v\*/);
  failing('installers.yml', edit(yml, "    tags:\n      - 'v*'\n", '    branches: [main]\n'), /Branch push/);
  failing('installers.yml', edit(yml, 'contents: read', 'contents: write'), /contents: read/);
  failing('installers.yml', edit(yml, 'jobs:\n  plan:\n', 'jobs:\n  plan:\n    permissions:\n      contents: write\n'), /permissions/);
  failing('installers.yml', `${yml}      - run: gh release create v1\n`, /publish/);
  failing('installers.yml', `${yml}        env:\n          K: \${{ secrets.TYPESAFE_API_KEY }}\n`, /secret/);
  failing('installers.yml', `${yml}        env:\n          K: \${{ secrets.MACOS_NOTARY_PASSWORD }}\n`, /only.*tag/);
  failing('installers.yml', yml.replace(/^ +retention-days:.*\n/m, ''), /retention-days/);
});

test('a push to a branch is allowed only for the website, on main', () => {
  const yml = read('pages.yml');
  assert.deepEqual(checkWorkflowFile('pages.yml', yml), []);
  // The same trigger under another name is refused.
  failing('other.yml', yml, /Branch push/);
  failing('pages.yml', edit(yml, 'branches: [main]', 'branches: [main, dev]'), /Branch push/);
  failing('pages.yml', edit(yml, 'branches: [main]', "branches: ['**']"), /Branch push/);
  failing('pages.yml', edit(yml, "      - 'site/**'\n", "      - '**'\n"), /Branch push/);
  failing('pages.yml', yml.replace(/    paths:\n(      - .*\n)+/, ''), /Branch push/);
  failing('pages.yml', edit(yml, '    branches: [main]\n', ''), /Branch push/);
});

test('pages.yml has only the rights it needs, one run at a time and a timeout', () => {
  const yml = read('pages.yml');
  failing('pages.yml', edit(yml, 'contents: read', 'contents: write'), /permissions/);
  failing('pages.yml', edit(yml, 'cancel-in-progress: false', 'cancel-in-progress: true'), /one deployment/);
  failing('pages.yml', yml.replace(/^ +timeout-minutes:.*\n/m, ''), /timeout-minutes/);
  failing('pages.yml', edit(yml, 'path: site\n', 'path: .\n'), /path: site/);
});

for (const [name, runner, minutes, days] of [
  ['windows-trial.yml', 'windows-2025', 60, 5],
  ['macos-trial.yml', 'macos-15', 80, 5],
  ['benchmark.yml', 'ubuntu-24.04', 350, 14],
]) {
  test(`${name} runs only by hand, reads only, and has a limit`, () => {
    const yml = read(name);
    assert.deepEqual(checkWorkflowFile(name, yml), []);
    failing(name, edit(yml, 'on:\n', 'on:\n  pull_request:\n'), /unexpected trigger pull_request/);
    failing(name, edit(yml, 'on:\n', 'on:\n  schedule:\n'), /unexpected trigger schedule/);
    failing(name, edit(yml, 'on:\n', "on:\n  push:\n    tags:\n      - 'v*'\n"), /unexpected trigger push/);
    failing(name, edit(yml, 'on:\n  workflow_dispatch:\n', 'on: [workflow_dispatch, pull_request]\n'), /no workflow_dispatch trigger/);
    failing(name, edit(yml, 'contents: read', 'contents: write'), /contents: read/);
    failing(name, edit(yml, 'contents: read', 'contents: read\n  actions: write'), /contents: read/);
    failing(name, edit(yml, '    runs-on:', '    permissions: write-all\n    runs-on:'), /own permissions/);
    failing(name, yml.replace(/^ {4}timeout-minutes:.*\n/m, ''), /time limit/);
    failing(name, yml.replace(/^ {4}timeout-minutes:.*\n/m, `    timeout-minutes: ${minutes + 1}\n`), /time limit/);
    failing(name, yml.replace(/^ {4}timeout-minutes:.*\n/m, '    timeout-minutes: ${{ 600 }}\n'), /time limit/);
    failing(name, edit(yml, `runs-on: ${runner}`, `runs-on: ${runner}-8core`), /must run on/);
    failing(name, edit(yml, 'jobs:\n', `jobs:\n  more:\n    runs-on: ${runner}\n    timeout-minutes: 5\n`), /one job/);
    failing(name, edit(yml, '    runs-on:', '    strategy:\n      matrix:\n        n: [1, 2]\n    runs-on:'), /matrix/);
  });

  test(`${name} has no secrets, pinned actions, and artifacts for at most ${days} days`, () => {
    const yml = read(name);
    for (const secret of ['secrets.TYPESAFE_API_KEY', "secrets['KEY']", 'github.token', "github['token']", 'toJSON(github)']) {
      failing(name, `${yml}        env:\n          K: \${{ ${secret} }}\n`, /secret/);
    }
    failing(name, edit(yml, 'persist-credentials: false', 'persist-credentials: true'), /persist-credentials/);
    failing(name, yml.replace(/^ +retention-days:.*\n/m, ''), /retention-days/);
    failing(name, yml.replace(/retention-days:.*/, `retention-days: ${days + 1}`), /retention-days/);
    failing(name, yml.replace(/actions\/checkout@\S+/, 'actions/checkout@v7'), /Pinned actions/);
    failing(name, `${yml}      - run: gh release create v1\n`, /publish/);
    const others = [verifyYml, macosYml, read('installers.yml'), read('pages.yml')];
    assert.deepEqual(checkKnownActions(name, yml, others), []);
    const newAction = yml.replace(/actions\/checkout@\S+/, `actions/cache@${SHA}`);
    assert.match(checkKnownActions(name, newAction, others).join(), /actions\/cache.*not used in another workflow/);
    const newCommit = yml.replace(/actions\/checkout@\S+/, `actions/checkout@${'a'.repeat(40)}`);
    assert.match(checkKnownActions(name, newCommit, others).join(), /not used in another workflow/);
  });
}

test('a workflow file that is not in the list is refused', () => {
  // The same content under another name, so only the name is wrong.
  failing('windows-trial-2.yml', read('windows-trial.yml'), /not in the list of workflows/);
  failing('windows-trial.yaml', read('windows-trial.yml'), /not in the list of workflows/);
});

test('jdownloader-formats.yml runs only by hand, reads only, and gives out nothing but its log', () => {
  const name = 'jdownloader-formats.yml';
  const yml = read(name);
  assert.deepEqual(checkWorkflowFile(name, yml), []);
  failing(name, edit(yml, 'on:\n', 'on:\n  pull_request:\n'), /unexpected trigger pull_request/);
  failing(name, edit(yml, 'on:\n', 'on:\n  schedule:\n'), /unexpected trigger schedule/);
  failing(name, edit(yml, 'contents: read', 'contents: write'), /contents: read/);
  failing(name, edit(yml, 'timeout-minutes: 20', 'timeout-minutes: 21'), /time limit/);
  failing(name, edit(yml, 'runs-on: ubuntu-24.04', 'runs-on: self-hosted'), /ubuntu/);
  failing(name, `${yml}        env:\n          K: \${{ secrets.KEY }}\n`, /secret/);
  failing(name, edit(yml, 'persist-credentials: false', 'persist-credentials: true'), /persist-credentials/);
  failing(name, `${yml}      - uses: actions/upload-artifact@${SHA}\n`, /only the log/);
});
