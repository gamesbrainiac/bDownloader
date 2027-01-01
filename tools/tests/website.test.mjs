// Checks of site/ that need no browser. The website's scenarios run in tools/website/browser.test.mjs.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const site = fileURLToPath(new URL('../../site', import.meta.url));
const html = readFileSync(join(site, 'index.html'), 'utf8');
const missing = readFileSync(join(site, '404.html'), 'utf8');
const css = readFileSync(join(site, 'style.css'), 'utf8');
const policy = (text) => /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(text)?.[1];

test('the policy of both pages allows only this site, and no scripts', () => {
  assert.equal(policy(html), "default-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'");
  assert.match(policy(missing), /^default-src 'none'; style-src 'sha256-[A-Za-z0-9+/]{43}='; base-uri 'none'; form-action 'none'$/);
  for (const text of [html, missing]) assert.doesNotMatch(text, /<script|<iframe|<form|\son\w+=|\sstyle=/i);
});

test('everything the page loads is a file of this site, with a relative address', () => {
  const loaded = [
    ...[...html.matchAll(/<(?:link|img|source|video|audio|object|embed)\b[^>]*?\b(?:href|src|data)="([^"]*)"/g)].map((m) => m[1]),
    ...[...css.matchAll(/url\(["']?([^"')]+)/g)].map((m) => m[1]),
  ];
  assert.ok(loaded.length >= 6);
  for (const address of loaded) {
    assert.doesNotMatch(address, /^(?:[a-z]+:|\/)/i);
    assert.ok(existsSync(join(site, address)), `${address} does not exist`);
  }
  assert.doesNotMatch(css, /@import/);
});

test('every link leads somewhere: a section, a file, or a complete https address', () => {
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  for (const [, href] of html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)) {
    if (href.startsWith('#')) assert.ok(ids.has(href.slice(1)), `${href} does not exist`);
    else if (!href.startsWith('https://')) {
      assert.doesNotMatch(href, /^(?:[a-z]+:|\/)/i);
      assert.ok(existsSync(join(site, href)), `${href} does not exist`);
    }
  }
});

test('the page has a title, a description, an icon and a social picture', () => {
  assert.match(html, /<title>[^<]{10,70}<\/title>/);
  assert.match(html, /<meta name="description" content="[^"]{50,160}">/);
  assert.match(html, /<link rel="icon" href="icon\.svg"/);
  const picture = /property="og:image" content="https:\/\/gamesbrainiac\.github\.io\/bDownloader\/([^"]+)"/.exec(html)[1];
  const png = readFileSync(join(site, picture));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
});

test('the font comes with its licence', () => {
  assert.match(readFileSync(join(site, 'fonts', 'OFL.txt'), 'utf8'), /SIL OPEN FONT LICENSE Version 1\.1/);
});

/** The page, and every file that it or its styles load. A social picture is not loaded, but counted all the same. */
function loads(page) {
  const files = new Set([page]);
  for (const file of files) {
    if (!/\.(html|css)$/.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    const found = [
      ...[...text.matchAll(/<(?:link|img|source|video|audio|object|embed)\b[^>]*?\b(?:href|src|data)="([^"]*)"/g)].map((m) => m[1]),
      ...[...text.matchAll(/url\(["']?([^"')]+)/g)].map((m) => m[1]),
      ...[...text.matchAll(/property="og:image" content="https:\/\/gamesbrainiac\.github\.io\/bDownloader\/([^"]+)"/g)].map((m) => m[1]),
    ];
    for (const address of found) files.add(join(dirname(file), address));
  }
  return [...files];
}

for (const name of readdirSync(site, { recursive: true }).filter((file) => file.endsWith('.html'))) {
  test(`${name} stays light with all that it loads`, () => {
    const files = loads(join(site, name));
    if (name !== '404.html') assert.ok(files.some((file) => file.endsWith('.woff2')), 'the font is counted');
    const total = files.reduce((sum, file) => sum + statSync(file).size, 0);
    assert.ok(total <= 150_000, `${total} bytes`);
  });
}

for (const name of ['tutorial', 'guide', 'reference']) {
  test(`the links of the plugin ${name} lead somewhere, and its policy is the one of the home page`, () => {
    const text = readFileSync(join(site, 'plugins', `${name}.html`), 'utf8');
    assert.equal(policy(text), policy(html));
    assert.doesNotMatch(text, /<script|<iframe|<form|\son\w+=|\sstyle=/i);
    const links = [...text.matchAll(/<(?:a|link|img)\b[^>]*?\b(?:href|src)="([^"]*)"/g)].map((m) => m[1]);
    assert.ok(links.length > 10);
    for (const link of links.filter((l) => !l.startsWith('https://'))) {
      const [file, part] = link.split('#');
      const target = file ? join(site, 'plugins', file) : undefined;
      if (target) assert.ok(existsSync(target), `${link} does not exist`);
      if (part) assert.ok((target ? readFileSync(target, 'utf8') : text).includes(`id="${part}"`), `${link} does not exist`);
    }
  });
}
