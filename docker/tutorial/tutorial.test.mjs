// The tutorial's scenario, in containers. scripts/side-test runs it: verify's image has no Docker.
// docker/tutorial/inside has the steps, and docker/tutorial/host.mjs the world around them.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('[plugin-sdk] Tutorial from start to end', () => {
  const { status, stdout, stderr } = spawnSync(fileURLToPath(new URL('run', import.meta.url)), { encoding: 'utf8', maxBuffer: 1 << 28 });
  assert.equal(status, 0, `${stdout}\n${stderr}`);
  assert.match(stdout, /^ok {4}after the right answer the file is downloaded, and is identical$/m);
});
