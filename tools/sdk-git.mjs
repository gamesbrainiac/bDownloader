#!/usr/bin/env node
// The plugin SDK from GitHub, without GitHub: for tests of what an author does. Blood fetches the SDK from the address
// that a new plugin names, and ignores Git's own settings. So this is a proxy that answers for github.com itself, with a
// certificate that is made here, and sends nothing on. It serves one repository with the packages as they are in the checkout,
// committed or not.
//
//   node tools/sdk-git.mjs repository FOLDER    makes the repository there and prints its commit
//   node tools/sdk-git.mjs serve FOLDER         serves it, and writes FOLDER/env for the shell when it is ready
//
// Needs Git and OpenSSL.
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createServer } from 'node:https';
import { connect } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const ADDRESS = /url: "https:\/\/github\.com\/([a-z0-9-]+\/[a-z0-9-]+)"/;
const quiet = { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' };

function repositoryName() {
  const text = readFileSync(join(root, 'templates/plugin/package.blood'), 'utf8');
  const name = ADDRESS.exec(text)?.[1];
  if (!name) throw new Error('templates/plugin/package.blood names no repository on GitHub');
  return name;
}

export function makeRepository(folder) {
  const work = join(folder, 'work');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=check', '-c', 'user.email=check@example.invalid', ...args], { ...quiet, cwd: work });
  mkdirSync(work, { recursive: true });
  git('init', '-q');
  for (const name of ['pkg/plugin', 'pkg/consent', 'workspace.blood', 'LICENSE']) cpSync(join(root, name), join(work, name), { recursive: true });
  git('add', '.');
  git('commit', '-q', '-m', 'sdk');
  const commit = git('rev-parse', 'HEAD').trim();
  const bare = join(folder, 'git', repositoryName());
  execFileSync('git', ['clone', '-q', '--bare', work, bare], quiet);
  // As GitHub: a commit can be asked for by its name.
  execFileSync('git', ['-C', bare, 'config', 'uploadpack.allowAnySHA1InWant', 'true'], quiet);
  rmSync(work, { recursive: true });
  return commit;
}

// One request to Git's own program for HTTP, which speaks CGI.
export function answer(folder, request, response) {
  const url = new URL(request.url, 'https://github.com');
  const child = spawn('git', ['http-backend'], {
    stdio: ['pipe', 'pipe', 'inherit'],
    env: {
      PATH: process.env.PATH,
      GIT_PROJECT_ROOT: join(folder, 'git'),
      GIT_HTTP_EXPORT_ALL: '1',
      // The folder can be of another user than this program.
      GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'safe.directory', GIT_CONFIG_VALUE_0: '*',
      PATH_INFO: url.pathname,
      QUERY_STRING: url.search.slice(1),
      REQUEST_METHOD: request.method,
      CONTENT_TYPE: request.headers['content-type'] ?? '',
      HTTP_CONTENT_ENCODING: request.headers['content-encoding'] ?? '',
      GIT_PROTOCOL: request.headers['git-protocol'] ?? '',
    },
  });
  request.pipe(child.stdin);
  const parts = [];
  child.stdout.on('data', (part) => parts.push(part));
  child.on('close', () => {
    const all = Buffer.concat(parts);
    const end = all.indexOf('\r\n\r\n');
    for (const line of all.subarray(0, Math.max(end, 0)).toString().split('\r\n')) {
      const [name, value] = [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()];
      if (name === 'Status') response.statusCode = Number.parseInt(value, 10);
      else if (name) response.setHeader(name, value);
    }
    response.end(all.subarray(end + 4));
  });
}

// Gives the variables that an author's shell needs, and a function that ends it.
export async function serve(folder) {
  const [key, cert] = [join(folder, 'key.pem'), join(folder, 'cert.pem')];
  if (!existsSync(cert)) {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=github.com',
      '-addext', 'subjectAltName=DNS:github.com', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  }
  const github = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (q, a) => answer(folder, q, a));
  const proxy = http.createServer((_, response) => response.writeHead(403).end());
  proxy.on('connect', (request, socket, head) => {
    socket.on('error', () => {});
    if (request.url !== 'github.com:443') {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const to = connect(github.address().port, '127.0.0.1', () => {
      socket.write('HTTP/1.1 200 OK\r\n\r\n');
      to.write(head);
      socket.pipe(to).pipe(socket);
    });
    to.on('error', () => socket.destroy());
  });
  for (const server of [github, proxy]) await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const address = `http://127.0.0.1:${proxy.address().port}`;
  const close = () => [github, proxy].forEach((server) => { server.close(); server.closeAllConnections(); });
  return { env: { HTTPS_PROXY: address, https_proxy: address, NO_PROXY: '', no_proxy: '', GIT_SSL_CAINFO: cert }, close };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what, folder] = process.argv.slice(2);
  if (what === 'repository' && folder) {
    console.log(makeRepository(folder));
  } else if (what === 'serve' && folder) {
    const { env } = await serve(folder);
    writeFileSync(join(folder, 'env.new'), Object.entries(env).map(([k, v]) => `export ${k}='${v}'\n`).join(''));
    renameSync(join(folder, 'env.new'), join(folder, 'env'));
  } else {
    console.error('usage: sdk-git.mjs repository|serve FOLDER');
    process.exit(2);
  }
}
