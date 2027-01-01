import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { without } from '../windows-trial.mjs';

const read = (path) => readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8');

test('the Windows trial: a workspace loses the members that it cannot have, and only those', () => {
  const text = 'Workspace {\n    members: [\n        "."\n        "pkg/*"\n    ]\n}\n';
  assert.equal(without(text, ['.']), 'Workspace {\n    members: [\n        "pkg/*"\n    ]\n}\n');
  assert.throws(() => without(text, ['apps/*']), /no member "apps\/\*"/);
});

test('the Windows trial takes its packages from the list that is checked here', () => {
  const script = read('docs/findings/windows/trial.ps1');
  const names = Object.keys(JSON.parse(read('docs/findings/windows/workspaces.json')));
  const used = [...script.matchAll(/(?:Build-Trial|New-Workspace) '(\w+)'/g)].map((match) => match[1]);
  for (const name of names) assert.ok(used.includes(name), `${name} is in the list, and the trial does not use it`);
  assert.doesNotMatch(script, /Build-Trial '\w+' @\(/, 'a list of packages of its own');
});
