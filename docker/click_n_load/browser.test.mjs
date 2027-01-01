// Sends links from real pages in Chromium to the program in main.blood. Run by docker/click_n_load/check.
// Chromium is told to treat site.test as a site on the internet. It is on this device, because the
// container has no network.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { createServer as createPlainServer } from 'node:http';
import { createServer } from 'node:https';
import { connect, createServer as createTcpServer } from 'node:net';
import { after, afterEach, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';

const SITE = 'https://site.test:8443';
const PLAIN_SITE = 'http://site.test:8080';
const APP = 'http://127.0.0.1:9666';
const KEY = '31323334353637383930393837363534';
// The example of docs/protocols/click-n-load.md.
const CRYPTED = 'jPSg6j5KLMF3DzEiDbO5f8oVJWJnymgJUzqnqCIkeeiAN6IBFJDF1cTEYeM9BPuBc4/z/PaZ/e0ZWcDhs+4iuA==';
const BOTH = 'https://files.test/a.zip https://files.test/b.zip';
const HAS_IPV6 = existsSync('/proc/net/if_inet6');

let site;
let plainSite;
let browser;
let app;

before(async () => {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=site.test',
    '-keyout', '/tmp/key.pem', '-out', '/tmp/cert.pem'], { stdio: 'ignore' });
  const serve = (request, response) => response.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>site</title>');
  site = createServer({ key: readFileSync('/tmp/key.pem'), cert: readFileSync('/tmp/cert.pem') }, serve).listen(8443, '127.0.0.1');
  plainSite = createPlainServer(serve).listen(8080, '127.0.0.1');
  await Promise.all([once(site, 'listening'), once(plainSite, 'listening')]);
  browser = await chromium.launch({
    args: ['--host-resolver-rules=MAP site.test 127.0.0.1, MAP evil.test 127.0.0.1', '--ip-address-space-overrides=127.0.0.1:8443=public,127.0.0.1:8080=public'],
  });
});

after(async () => {
  await browser?.close();
  site?.close();
  plainSite?.close();
});

afterEach(async () => {
  app?.kill();
  app = undefined;
  await sleep(50);
});

// Starts the program and waits until it says that it has started. `lines` is what the app shows or takes.
async function start(...args) {
  app = spawn('/cnl', args, { stdio: ['ignore', 'pipe', 'inherit'] });
  const lines = [];
  app.stdout.setEncoding('utf8').on('data', (text) => lines.push(...text.split('\n').filter(Boolean)));
  const running = app;
  running.said = async (part) => {
    for (let i = 0; i < 100; i++) {
      const line = lines.find((l) => l.includes(part));
      if (line) return line;
      await sleep(50);
    }
    assert.fail(`the app did not say "${part}", but: ${lines.join(' | ')}`);
  };
  running.lines = lines;
  await running.said('started');
  return running;
}

// A page of the site, for which the user has said yes when Chromium asked about this device.
async function open(t, address = SITE) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  t.after(() => context.close());
  await context.grantPermissions(['local-network-access'], { origin: address });
  const page = await context.newPage();
  await page.goto(`${address}/links?q=1`);
  return page;
}

const post = (page, path, fields) =>
  page.evaluate(async ([url, body]) => {
    const response = await fetch(url, { method: 'POST', body: new URLSearchParams(body) });
    return [response.status, await response.text()];
  }, [APP + path, fields]);

// The addresses that listen on port 9666, as the kernel lists them.
function listening() {
  const found = [];
  for (const file of ['/proc/net/tcp', '/proc/net/tcp6']) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split('\n').slice(1)) {
      const [, local, , state] = line.trim().split(/\s+/);
      if (state === '0A' && local.endsWith(':25C2')) found.push(local.split(':')[0]);
    }
  }
  return found.sort();
}

test('a page finds the app and sends plain and encrypted links', async (t) => {
  await start('allowed');
  const page = await open(t);
  const found = await page.evaluate((src) => new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.onload = () => resolve(window.jdownloader);
    script.onerror = () => reject(new Error('the script did not load'));
    script.src = src;
    document.head.append(script);
  }), `${APP}/jdcheck.js`);
  assert.equal(found, true);

  const urls = BOTH.replace(' ', '\r\n');
  assert.deepEqual(await post(page, '/flash/add', { urls, package: 'Plain' }), [200, 'success\r\n']);
  await app.said(`links ${BOTH} package=Plain from ${SITE}`);
  const jk = `function f(){ return '${KEY}';}`;
  assert.deepEqual(await post(page, '/flash/addcrypted2', { crypted: CRYPTED, jk, package: 'Encrypted' }), [200, 'success\r\n']);
  await app.said(`links ${BOTH} package=Encrypted from ${SITE}`);
});

test('a form that opens its answer in a new window works', async (t) => {
  await start('allowed');
  const send = async (address, name) => {
    const page = await open(t, address);
    await page.evaluate(([action, title]) => {
      document.body.innerHTML = `<form method="post" target="_blank" action="${action}">
        <textarea name="urls">https://files.test/a.zip</textarea><input name="package" value="${title}"></form>`;
      document.forms[0].submit();
    }, [`${APP}/flash/add`, name]);
    return app.said(`package=${name}`);
  };
  assert.match(await send(PLAIN_SITE, 'Plain'), /from http:\/\/site\.test:8080$/);
  // Chromium sends `Origin: null` and no `Referer` with a form from https to http, so nothing says which page it is.
  assert.match(await send(SITE, 'Secure'), /from unknown page$/);
});

test('a request that the browser asks about first is answered', async (t) => {
  await start('allowed');
  const page = await open(t);
  const status = await page.evaluate(async (url) => (await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'urls=https%3A%2F%2Ffiles.test%2Fc.zip',
  })).status, `${APP}/flash/add`);
  assert.equal(status, 200);
  await app.said('links https://files.test/c.zip');
});

test('more than 10 MiB is refused, and the app goes on', async (t) => {
  await start('allowed');
  const page = await open(t);
  const [status, text] = await page.evaluate(async (url) => {
    const response = await fetch(url, { method: 'POST', body: new URLSearchParams({ urls: 'a'.repeat(11 * 1024 * 1024) }) });
    return [response.status, await response.text()];
  }, `${APP}/flash/add`);
  assert.equal(status, 413);
  assert.match(text, /^failed /);
  await app.said('refused The page sent more than 10 MiB.');
  assert.equal((await post(page, '/flash/add', { urls: 'https://files.test/a.zip' }))[0], 200);
});

test('a site that points its name to this device reads nothing', async (t) => {
  await start('allowed');
  const page = await browser.newPage();
  t.after(() => page.close());
  const response = await page.goto('http://evil.test:9666/jdcheck.js').catch((error) => error);
  // Chromium shows an error page for an answer without a body.
  assert.ok(response instanceof Error ? /ERR_HTTP_RESPONSE_CODE_FAILURE/.test(response.message) : response.status() === 403, String(response));
  assert.doesNotMatch(await page.content(), /jdownloader=/);
  assert.equal(app.lines.length, 1);
});

test('connections that stay open or send slowly do not hold up a page', async (t) => {
  await start('allowed');
  const page = await open(t);
  const held = [];
  t.after(() => held.forEach((socket) => socket.destroy()));
  for (let i = 0; i < 60; i++) {
    const socket = connect(9666, '127.0.0.1').on('error', () => {});
    if (i % 2) socket.write(`POST /flash/add HTTP/1.1\r\nHost: 127.0.0.1:9666\r\nContent-Length: 9000000\r\n\r\nurls=`);
    held.push(socket);
  }
  await sleep(200);
  const begin = performance.now();
  assert.equal((await post(page, '/flash/add', { urls: 'https://files.test/a.zip' }))[0], 200);
  const took = performance.now() - begin;
  assert.ok(took < 1000, `it took ${took} ms`);
  // All of them are ended after a while, without the other side doing anything.
  const silent = connect(9666, '127.0.0.1').resume();
  const opened = performance.now();
  await once(silent, 'close');
  assert.ok(performance.now() - opened < 7000);
});

test('it listens only for this device', async () => {
  await start('allowed');
  const expected = ['0100007F', ...(HAS_IPV6 ? ['00000000000000000000000001000000'] : [])];
  assert.deepEqual(listening(), expected.sort());
});

test('it listens only while the user allows it', async () => {
  await start('not-asked');
  assert.deepEqual(listening(), []);
  app.kill();
  await start('refused');
  assert.deepEqual(listening(), []);
  app.kill();
  await start('allowed', '500');
  assert.notDeepEqual(listening(), []);
  await app.said('turned off');
  assert.deepEqual(listening(), []);
});

test('a port that another program has is named, and the app goes on', async (t) => {
  const other = createTcpServer().listen(9666, '0.0.0.0');
  await once(other, 'listening');
  t.after(() => other.close());
  await start('allowed');
  await app.said('another program, maybe JDownloader, uses port 9666');
  await app.said('started, listening: false');
  assert.equal(app.exitCode, null);
});

test('it can be turned on again at once after it has served pages', async (t) => {
  await start('allowed');
  const page = await open(t);
  await post(page, '/flash/add', { urls: 'https://files.test/a.zip' });
  app.kill();
  await once(app, 'exit');
  await start('allowed');
  await app.said('listening: true');
});
