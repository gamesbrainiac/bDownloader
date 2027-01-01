// The scenarios of "Released by a person", on scripts/prepare-release in a repository of their own with a
// remote of their own. Its checks are stand-ins that note that they ran; everything else is the real script.
// `git` records every command, and `gh`, which could publish, fails the test if it is called at all.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const CHECKS = ['scripts/verify', 'scripts/privacy-test', 'scripts/website-test', 'scripts/side-test',
  'third_party/blood-ui/apply', 'scripts/package-test'];
const REAL_GIT = spawnSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();

function file(path, text, mode = 0o644) {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, text);
  chmodSync(path, mode);
  return path;
}

// A checkout whose commit is on main of its origin.
function release(t) {
  const dir = mkdtempSync(join(tmpdir(), 'bd-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const work = join(dir, 'work');
  const log = file(join(dir, 'log'), '');
  const env = {
    PATH: `${join(dir, 'bin')}:${process.env.PATH}`, LOG: log, HOME: dir, GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@example.test', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@example.test',
  };
  file(join(dir, 'bin', 'git'), `#!/bin/sh\necho "git $1" >>"$LOG"\nexec ${REAL_GIT} "$@"\n`, 0o755);
  file(join(dir, 'bin', 'gh'), '#!/bin/sh\necho "gh $*" >>"$LOG"\nexit 1\n', 0o755);
  for (const check of CHECKS) {
    // It fails when FAILING names it, which the repository does not hold.
    file(join(work, check), `#!/bin/sh\necho "check ${check} $*" >>"$LOG"\n[ "\${FAILING:-}" != ${check} ]\n`, 0o755);
  }
  mkdirSync(join(work, 'scripts'), { recursive: true });
  copyFileSync(join(repo, 'scripts/prepare-release'), join(work, 'scripts/prepare-release'));
  chmodSync(join(work, 'scripts/prepare-release'), 0o755);
  file(join(work, 'pkg/store/lib.blood'), 'pub const APP_VERSION: str = "1.2.0"\n');
  file(join(work, 'pkg/registry/package.blood'), 'Package { name: "bd.registry" }\n');
  file(join(work, 'tools/libcurl-check.mjs'), 'process.exit(process.env.LIBCURL_BAD ? 1 : 0);\n');
  // The real rule of the written permission.
  const registry = pathToFileURL(join(repo, 'tools/registry.mjs')).href;
  file(join(work, 'tools/registry.mjs'), `export { hasTorboxPermission } from ${JSON.stringify(registry)};\n`);
  file(join(work, 'docs/protocols/torbox.md'), '# TorBox\n');

  const git = (...args) => {
    const result = spawnSync(REAL_GIT, args, { cwd: work, env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-qm', 'first');
  git('init', '-q', '--bare', '../origin.git');
  git('remote', 'add', 'origin', '../origin.git');
  git('push', '-q', 'origin', 'main');
  const run = (args = ['1.2.0'], more = {}) => {
    writeFileSync(log, '');
    const result = spawnSync('bash', [join(work, 'scripts/prepare-release'), ...args], {
      cwd: dir, env: { ...env, ...more }, encoding: 'utf8',
    });
    return { ...result, log: readFileSync(log, 'utf8').trim().split('\n') };
  };
  const tags = () => git('tag', '--list') + git('ls-remote', '--tags', 'origin');
  return { work, git, run, tags };
}

const refused = (result, why) => {
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, why);
  assert.doesNotMatch(result.stdout, /git tag|gh release/);
};

test('[distribution] Prepare a release', (t) => {
  const { git, run, tags } = release(t);
  const commit = git('rev-parse', 'HEAD');

  // WHEN the release script has checked everything
  const done = run();
  assert.equal(done.status, 0, done.stderr);
  const ran = done.log.filter((line) => line.startsWith('check ')).map((line) => line.split(' ')[1]);
  assert.deepEqual(ran, CHECKS);
  assert.ok(done.log.includes('check scripts/package-test --always'));

  // THEN it prints the commands to publish and does not run them
  assert.match(done.stdout, new RegExp(`git tag -a v1\\.2\\.0 -m "bDownloader 1\\.2\\.0" ${commit}`));
  assert.match(done.stdout, /git push origin v1\.2\.0\n/);
  assert.match(done.stdout, /gh release create v1\.2\.0 .* --draft/);
  assert.equal(tags(), '');
  // It only ever reads: no command of Git that writes or sends, and none of gh.
  const reads = ['git rev-parse', 'git status', 'git ls-remote', 'git cat-file', 'git merge-base', 'git tag'];
  assert.deepEqual(done.log.filter((line) => /^(git|gh) /.test(line) && !reads.includes(line)), []);

  // No argument makes it publish.
  for (const args of [[], ['--publish'], ['1.2.0', '--publish'], ['1.2.0; git push'], ['$(git push)']]) {
    const result = run(args);
    assert.equal(result.status, 2, String(args));
    assert.deepEqual(result.log, [''], String(args));
  }
});

test('[distribution] Failed checks', (t) => {
  const { work, git, run, tags } = release(t);

  // GIVEN a commit whose checks have not passed, WHEN a release is prepared, THEN it is refused
  for (const check of CHECKS) {
    const result = run(['1.2.0'], { FAILING: check });
    refused(result, new RegExp(`the check \`${check}[^\`]*\` has not passed`));
  }

  // The other reasons to refuse.
  refused(run(['1.3.0']), /the app says 1\.2\.0/);
  refused(run(['1.2.0'], { LIBCURL_BAD: '1' }), /libcurl did not pass/);
  file(join(work, 'new'), 'x');
  refused(run(), /changes that are in no commit/);
  git('add', '-A');
  git('commit', '-qm', 'not on main');
  refused(run(), /is not on origin's main/);
  git('push', '-q', 'origin', 'main');
  git('tag', 'v1.2.0');
  refused(run(), /there is a tag v1\.2\.0 already/);
  git('tag', '-d', 'v1.2.0');

  // TorBox's plugin in the release needs its written permission.
  file(join(work, 'pkg/registry/package.blood'), 'Package { deps: [Dep { name: "bd.plugins.torbox" }] }\n');
  git('commit', '-qam', 'torbox');
  git('push', '-q', 'origin', 'main');
  refused(run(), /records no written permission/);
  file(join(work, 'docs/protocols/torbox.md'), '# TorBox\n## Written permission\nTorBox written permission: granted 2027-03-04, in the mail\n');
  git('commit', '-qam', 'permission');
  git('push', '-q', 'origin', 'main');
  assert.equal(run().status, 0);
  assert.equal(tags(), '');
});
