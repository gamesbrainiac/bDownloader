import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { hasTorboxPermission } from '../registry.mjs';

const tool = fileURLToPath(new URL('../registry.mjs', import.meta.url));

const manifest = (id, fields) =>
  `namespace bd.plugins.${id}\n\npub const MANIFEST: bd.plugin.Manifest = bd.plugin.Manifest {\n` +
  `    id: "${id}"\n    name: "Some"\n${fields}\n}\n\npub fn step(call: bd.plugin.Call) -> bd.plugin.Step { todo() }\n`;
const claiming = (id, ...hosts) => manifest(id, `    links: ${JSON.stringify(hosts)}\n    hosts: ["x.test"]`);

// A repository with these plugins: the name of each folder and the text of its lib.blood.
function repository(t, plugins) {
  const root = mkdtempSync(join(tmpdir(), 'registry-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [id, source] of Object.entries(plugins)) {
    mkdirSync(join(root, 'plugins', id), { recursive: true });
    writeFileSync(join(root, 'plugins', id, 'package.blood'), `Package { name: "bd.plugins.${id}", caps: [] }\n`);
    writeFileSync(join(root, 'plugins', id, 'lib.blood'), source);
  }
  const run = (...args) => {
    const result = spawnSync(process.execPath, [tool, ...args, root], { encoding: 'utf8' });
    return { status: result.status, out: result.stdout, err: result.stderr };
  };
  const read = (path) => readFileSync(join(root, path), 'utf8');
  return { root, run, read };
}

const listed = (text) => [...text.matchAll(/step: bd\.plugins\.(\w+)\.step/g)].map((match) => match[1]);

test('[site-plugins] Two plugins for one host', (t) => {
  const repo = repository(t, { first: claiming('first', 'one.test'), second: claiming('second', 'one.test') });
  const run = repo.run();
  assert.equal(run.status, 1);
  assert.match(run.err, /plugins\/first and plugins\/second both claim one\.test/);
  assert.throws(() => repo.read('pkg/registry/plugins_gen.blood'), /ENOENT/);
});

test('a host under another plugin’s host is claimed twice too', (t) => {
  const repo = repository(t, { a: claiming('a', 'files.one.test'), b: claiming('b', 'one.test') });
  assert.match(repo.run().err, /plugins\/a and plugins\/b both claim files\.one\.test and one\.test/);
  const apart = repository(t, { a: claiming('a', 'none.test'), b: claiming('b', 'one.test') });
  assert.equal(apart.run().status, 0);
});

test('the registry is sorted, the same on every run, and a release holds some plugins back', (t) => {
  const repo = repository(t, {
    zed: claiming('zed', 'zed.test'),
    torbox: manifest('torbox', '    hosts: ["x.test"]'),
    fakehost: manifest('fakehost', '    links: ["fake.test"]\n    hosts: ["x.test"]\n    plain_http: true'),
    alpha: claiming('alpha', 'alpha.test', 'a.test'),
    empty: 'namespace bd.plugins.empty\n',
  });
  assert.equal(repo.run().status, 0);
  assert.deepEqual(listed(repo.read('pkg/testregistry/plugins_gen.blood')), ['alpha', 'fakehost', 'torbox', 'zed']);
  assert.deepEqual(listed(repo.read('pkg/registry/plugins_gen.blood')), ['alpha', 'zed']);
  assert.doesNotMatch(repo.read('pkg/registry/package.blood'), /fakehost|torbox/);
  assert.match(repo.read('pkg/testregistry/package.blood'), /bd\.plugins\.fakehost/);
  assert.match(repo.run().out, /4 plugin\(s\), 0 file\(s\) written/);
  assert.equal(repo.run('--check').status, 0);
});

test('the check fails when the registry is out of date, and changes nothing', (t) => {
  const repo = repository(t, { alpha: claiming('alpha', 'alpha.test') });
  assert.equal(repo.run().status, 0);
  mkdirSync(join(repo.root, 'plugins', 'beta'));
  writeFileSync(join(repo.root, 'plugins', 'beta', 'package.blood'), 'Package { name: "bd.plugins.beta", caps: [] }\n');
  writeFileSync(join(repo.root, 'plugins', 'beta', 'lib.blood'), claiming('beta', 'beta.test'));
  const run = repo.run('--check');
  assert.equal(run.status, 1);
  assert.match(run.err, /out of date: .*pkg\/registry\/plugins_gen\.blood/);
  assert.deepEqual(listed(repo.read('pkg/registry/plugins_gen.blood')), ['alpha']);
});

test('only the fake host may have plain_http', (t) => {
  const repo = repository(t, { other: manifest('other', '    hosts: ["x.test"]\n    plain_http: true') });
  const run = repo.run();
  assert.equal(run.status, 1);
  assert.match(run.err, /plugins\/other: has plain_http/);
});

test('a manifest that cannot be read for certain is refused', (t) => {
  const cases = {
    computed: manifest('computed', '    links: LINKS\n    hosts: ["x.test"]'),
    shorthand: manifest('shorthand', '    links\n    hosts: ["x.test"]'),
    spread: manifest('spread', '    ..other.MANIFEST'),
    upper: claiming('upper', 'One.test'),
    renamed: claiming('renamed', 'a.test').replace('id: "renamed"', 'id: "else"'),
    indirect: 'namespace bd.plugins.indirect\npub const MANIFEST: bd.plugin.Manifest = other()\npub fn step() {}\n',
    half: 'namespace bd.plugins.half\npub fn step() {}\n',
  };
  for (const [id, source] of Object.entries(cases)) {
    const run = repository(t, { [id]: source }).run();
    assert.equal(run.status, 1, id);
    assert.match(run.err, new RegExp(`FAIL plugins/${id}: `), id);
  }
});

// A repository with TorBox's plugin and these protocol notes, or none. Says whether each build has it.
function torbox(t, notes) {
  const repo = repository(t, { torbox: manifest('torbox', '    hosts: ["x.test"]') });
  if (notes !== undefined) {
    mkdirSync(join(repo.root, 'docs', 'protocols'), { recursive: true });
    writeFileSync(join(repo.root, 'docs', 'protocols', 'torbox.md'), notes);
  }
  assert.equal(repo.run().status, 0);
  return {
    release: listed(repo.read('pkg/registry/plugins_gen.blood')).includes('torbox'),
    releaseDependsOnIt: repo.read('pkg/registry/package.blood').includes('bd.plugins.torbox'),
    test: listed(repo.read('pkg/testregistry/plugins_gen.blood')).includes('torbox'),
  };
}

const heading = '## Written permission';
const record = 'TorBox written permission: granted 2027-03-04, e-mail kept by the owner';

test('a release build has no TorBox plugin without the record of its permission, and a test build has it', (t) => {
  const cases = {
    'no notes': undefined,
    'empty notes': '',
    'no record': '# TorBox\n\nAsk TorBox for written permission.\n',
    'an empty section': `# TorBox\n\n${heading}\n`,
    'an empty record': `${heading}\n\nTorBox written permission:\n`,
    'not granted': `${heading}\n\nTorBox written permission: refused 2027-03-04, e-mail\n`,
    'no date': `${heading}\n\nTorBox written permission: granted, e-mail\n`,
    'a date that is none': `${heading}\n\nTorBox written permission: granted 2027-02-30, e-mail\n`,
    'nowhere kept': `${heading}\n\nTorBox written permission: granted 2027-03-04,\n`,
    'more after a line break': `${heading}\n\nTorBox written permission: granted 2027-03-04,\ne-mail\n`,
    'outside the section': `# TorBox\n\n${record}\n`,
    'in a later section': `${heading}\n\n## Terms\n\n${record}\n`,
    'an example in a code block': `${heading}\n\n\`\`\`\n${record}\n\`\`\`\n`,
    'in a code block that never ends': `${heading}\n\n~~~\n${record}\n`,
    'in a comment': `${heading}\n\n<!--\n${record}\n-->\n`,
    'two records': `${heading}\n\n${record}\nTorBox written permission: withdrawn 2027-05-06\n`,
    'quoted': `${heading}\n\n> ${record}\n`,
  };
  for (const [name, notes] of Object.entries(cases)) {
    assert.deepEqual(torbox(t, notes), { release: false, releaseDependsOnIt: false, test: true }, name);
  }
});

test('the record of TorBox’s permission lets its plugin into a release build', (t) => {
  const notes = `# TorBox\r\n\r\n${heading}\r\n\r\n${record}\r\n\r\n## Terms\r\n\r\nSome.\r\n`;
  assert.deepEqual(torbox(t, notes), { release: true, releaseDependsOnIt: true, test: true });
});

test('this repository’s release build has TorBox’s plugin only if its notes record the permission', () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const read = (path) => readFileSync(join(root, path), 'utf8');
  const permitted = hasTorboxPermission(read('docs/protocols/torbox.md'));
  assert.equal(/torbox/.test(read('pkg/registry/plugins_gen.blood')), permitted);
  assert.match(read('pkg/testregistry/plugins_gen.blood'), /bd\.plugins\.torbox/);
});
