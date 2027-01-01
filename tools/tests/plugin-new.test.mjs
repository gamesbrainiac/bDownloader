// `bdownloader plugin new` in an empty folder, and then what its author does. Needs Blood, Clang, wasm-ld, Git and OpenSSL.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { makeRepository, serve } from '../sdk-git.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const blood = { ...process.env, BLOOD_TOOLCHAIN: 'local', BLOOD_TOOLCHAIN_AUTO: '0' };

// The command line of the app without its window and its plugin engine, which take minutes to build. docker/app has all of it.
const PROGRAM = `namespace bdownloader

layer NoWorker: bd.worker.Describer {
    fn describe(_file: [u8]) -> Result<bd.worker.Opened, bd.plugin.Fault> { .Err(.NotStarted) }
}

pub fn main() -> u8 {
    provide { std.sys.Host, NoWorker } {
        let .Plugin { task, json } = bd.cli.read(std.os.args()) else { return 9 }
        let ended = bd.author.run(task, ".", "COMMIT", json)
        std.sys.Stdio.write_out(ended.out) ?? ()
        std.sys.Stdio.write_err_bytes(ended.err) ?? ()
        ended.code
    }
}
`;

// Does not block this process, which has the server.
function run(program, args, cwd, env) {
  return new Promise((done) => {
    const child = spawn(program, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (part) => { text += part; });
    child.on('close', (code) => done({ code, text }));
  });
}

function buildProgram(dir, commit) {
  const names = ['accounts', 'author', 'cli', 'consent', 'engine', 'model', 'plugin', 'pluginstore', 'secrets', 'store', 'worker'];
  for (const name of names) cpSync(join(root, 'pkg', name), join(dir, 'pkg', name), { recursive: true });
  mkdirSync(join(dir, 'app'));
  writeFileSync(join(dir, 'app', 'main.blood'), PROGRAM.replace('COMMIT', commit));
  const deps = ['author', 'cli', 'plugin', 'worker'].map((name) => `Dep { name: "bd.${name}", caps: [] }`);
  writeFileSync(join(dir, 'app', 'package.blood'), `Package { name: "bdownloader", entry: "bdownloader.main", deps: [${deps.join(', ')}] }\n`);
  const toolchain = /\btoolchain:\s*"([^"]+)"/.exec(readFileSync(join(root, 'workspace.blood'), 'utf8'))[1];
  writeFileSync(join(dir, 'workspace.blood'), `Workspace { toolchain: "${toolchain}", members: ["app", "pkg/*"] }\n`);
  cpSync(join(root, 'package.lock'), join(dir, 'package.lock'));
  const options = { cwd: dir, env: blood, stdio: ['ignore', 'pipe', 'pipe'] };
  execFileSync('blood', ['pkg', 'lock'], options);
  execFileSync('blood', ['build', '--dev', 'bdownloader.main', '-o', 'bdownloader'], options);
  return join(dir, 'bdownloader');
}

test('[plugin-sdk] New plugin', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'plugin-new-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ['ws', 'github', 'author']) mkdirSync(join(dir, name));
  const commit = makeRepository(join(dir, 'github'));
  const program = buildProgram(join(dir, 'ws'), commit);

  const author = join(dir, 'author');
  const made = await run(program, ['plugin', 'new', 'videos'], author, process.env);
  assert.equal(made.code, 0, made.text);
  assert.deepEqual(readdirSync(author), ['videos']);
  const videos = join(author, 'videos');
  assert.deepEqual(readdirSync(videos).sort(), ['README.md', 'lib.blood', 'lib_tests.blood', 'package.blood']);

  // Only this step fetches something: the SDK.
  const github = await serve(join(dir, 'github'));
  const fetched = { ...blood, ...github.env, BLOOD_PKG_CACHE: join(dir, 'cache') };
  const locked = await run('blood', ['pkg', 'lock'], videos, fetched);
  github.close();
  assert.equal(locked.code, 0, locked.text);

  // The proxy is gone, so whatever asks for the network fails now.
  const tested = await run('blood', ['test'], videos, fetched);
  assert.match(tested.text, /passed=3 failed=0 /);
  assert.equal(tested.code, 0, tested.text);
  for (const check of ['check', 'lint']) {
    const checked = await run('blood', [check], videos, fetched);
    assert.equal(checked.code, 0, checked.text);
  }
  const command = ['build', 'videos', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '--opt', 's', '-o', 'videos.wasm'];
  const built = await run('blood', command, videos, { ...fetched, BLOOD_CPU: '-mno-simd128' });
  assert.equal(built.code, 0, built.text);
  const module = new WebAssembly.Module(readFileSync(join(videos, 'videos.wasm')));
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const exported = WebAssembly.Module.exports(module).map((e) => e.name);
  for (const name of ['bd_sdk', 'bd_manifest', 'bd_step']) assert.ok(exported.includes(name), `it exports no ${name}`);

  const again = await run(program, ['plugin', 'new', 'videos'], author, process.env);
  assert.equal(again.code, 1, again.text);
  assert.ok(existsSync(join(videos, 'videos.wasm')), 'the folder is unchanged');
});
