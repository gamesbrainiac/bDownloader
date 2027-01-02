import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { withEngine } from '../../packaging/wamr/windows.mjs';
import { misplaced } from '../../packaging/windows/engine.mjs';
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

test('the release for Windows has the engine in the program for plugin files, and not in the app', () => {
  const ours = read('pkg/wasm/package.blood');
  const windows = (text) => text.slice(text.indexOf('windows: Link {'));
  assert.match(windows(ours), /^windows: Link \{ c_sources: \["absent\.c"\] \}/);
  const changed = windows(withEngine(ours));
  for (const name of ['shim.c', 'rights.c', 'wamr/core/shared/platform/windows/win_thread.c', 'wamr/core/shared/platform/windows"']) assert.ok(changed.includes(name), name);
  assert.doesNotMatch(changed, /absent\.c|platform\/linux|common\/posix|PLATFORM_LINUX/);
  assert.equal(withEngine(ours).replace(/windows: Link \{[^}]*\}/, ''), ours.replace(/windows: Link \{[^}]*\}/, ''), 'the other systems stay as they are');
  assert.throws(() => withEngine(withEngine(ours)), /another way/);

  // First the app without it, then the engine, then the program for plugin files. installers.yml builds with app/build, which gives the source and runs this.
  const steps = read('packaging/windows/build.ps1').split('\n').filter((line) => line.startsWith('    Invoke-Step '));
  const at = (words) => steps.findIndex((line) => line.includes(words));
  assert.ok(at("'bd.app.main'") >= 0 && at("'bd.app.main'") < at('wamr/windows.mjs') && at('wamr/windows.mjs') < at("'bd.pluginfile.main'"), steps.join('\n'));
  assert.match(read('packaging/app/build'), /^"\$root\/packaging\/wamr\/add" "\$ws\/pkg\/wasm"/m);
  // And the finished programs are asked.
  const engine = Buffer.from('unsupported opcode\0section size mismatch: function body END opcode expected\0');
  const none = Buffer.from('this program does not run plugin files\0');
  assert.equal(misplaced(none, engine), '');
  assert.match(misplaced(none, none), /no engine/);
  assert.match(misplaced(engine, engine), /all its rights/);
  assert.match(read('packaging/windows.sh'), /windows\/engine\.mjs" "\$stage\/bdownloader\.exe" "\$stage\/bdownloader-plugins\.exe" \|\| die/);
});

test('the Windows trial keeps a list that a function gives as a list, also an empty one', () => {
  const script = read('docs/findings/windows/trial.ps1');
  for (const name of ['Get-KeptContainers', 'Get-StartLibraries', 'Get-Dependents']) {
    const calls = script.split('\n').filter((line) => line.includes(name) && !line.startsWith('function ') && !line.startsWith('#'));
    assert.ok(calls.length > 0, name);
    for (const line of calls) assert.ok(line.includes(`@(${name}`), `PowerShell makes $null of an empty list here: ${line.trim()}`);
  }
});
