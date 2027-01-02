// The website's scenarios, in a real browser. Run: node --test tools/website/browser.test.mjs
// It needs the `playwright` package (found through NODE_PATH too) and its Chromium. Without them every
// test here fails: nothing is skipped. That is why it is not in tools/tests, which also runs in an
// image that has no browser. Checks that need none are in tools/tests/website.test.mjs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const site = fileURLToPath(new URL('../../site', import.meta.url));
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const INSTALLER = /\.(dmg|deb|rpm|appimage|msi|exe|zip|gz|tgz|xz)([?#]|$)|\/releases?\b/i;

let server;
let browser;
let home;

// Serves site/ as GitHub Pages does: under /bDownloader/, with 404.html for everything else.
before(async () => {
  server = createServer(async (request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const name = path === '/bDownloader/' ? 'index.html' : path.startsWith('/bDownloader/') ? path.slice(13) : '';
    try {
      const body = await readFile(join(site, normalize(`/${name}`)));
      response.writeHead(200, { 'content-type': TYPES[extname(name)] ?? 'application/octet-stream' }).end(body);
    } catch {
      response.writeHead(404, { 'content-type': 'text/html' }).end(await readFile(join(site, '404.html')));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  home = `http://127.0.0.1:${server.address().port}/bDownloader/`;
  const { chromium } = createRequire(import.meta.url)('playwright');
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.close();
});

async function open(t, options = {}, address = home) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', ...options });
  t.after(() => context.close());
  const page = await context.newPage();
  const requests = [];
  const problems = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('requestfailed', (request) => problems.push(`failed: ${request.url()}`));
  const response = await page.goto(address, { waitUntil: 'networkidle' });
  return { context, page, requests, problems, response };
}

async function scrollToEnd(page) {
  await page.keyboard.press('Home');
  // Each step waits until the page is at the end or has moved, however busy the machine is.
  const atEnd = () => page.evaluate(() => innerHeight + scrollY >= document.documentElement.scrollHeight - 1);
  while (!(await atEnd())) {
    const before = await page.evaluate(() => scrollY);
    await page.mouse.wheel(0, 700);
    await page.waitForFunction((y) => scrollY > y, before, { timeout: 10_000 });
  }
  await page.waitForLoadState('networkidle');
}

// Elements whose content is wider or higher than they are, or that leave the window.
const cutOff = (page) =>
  page.evaluate(() => {
    const found = [];
    for (const element of document.querySelectorAll('body *')) {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (!box.width || style.display === 'none' || element.matches('.skip')) continue;
      const clips = style.overflowX !== 'visible' || style.overflowY !== 'visible';
      const over = element.clientWidth && style.display !== 'inline' && element.scrollWidth > element.clientWidth + 1;
      const under = clips && element.scrollHeight > element.clientHeight + 1;
      if (box.left < -0.5 || box.right > document.documentElement.clientWidth + 0.5 || over || under) {
        found.push(`${element.tagName.toLowerCase()}.${element.getAttribute('class') ?? ''}: ${element.textContent.trim().slice(0, 40)}`);
      }
    }
    return found;
  });

test('[website] Before the first release', async (t) => {
  const { page } = await open(t);
  const status = page.locator('.hero .status');
  assert.ok(await status.isVisible());
  assert.match(await status.innerText(), /In development\. There is no release yet/);
  assert.match(await page.locator('#downloads').innerText(), /No downloads yet[\s\S]*in development/);
  const links = await page.locator('a').evaluateAll((all) => all.map((a) => ({ href: a.href, download: a.hasAttribute('download') })));
  assert.ok(links.length > 5);
  assert.deepEqual(links.filter((a) => a.download || INSTALLER.test(a.href)), []);
  const features = page.locator('.feature, .private');
  assert.ok((await features.count()) >= 8);
  for (const feature of await features.all()) assert.match(await feature.locator('p.tag').innerText(), /^(Planned|Built, not released yet)$/);
});

test('[website] Pictures that are not the app', async (t) => {
  const { page } = await open(t);
  const pictures = page.locator('main [role=img], main img, main svg, main picture, main video, main canvas');
  assert.ok((await pictures.count()) >= 10);
  for (const picture of await pictures.all()) {
    const figure = picture.locator('xpath=ancestor::figure[1]');
    assert.equal(await figure.count(), 1, 'a picture is outside a figure');
    const mark = figure.locator('figcaption b');
    assert.ok(await mark.isVisible());
    // Only what is in shots/ is the app, which the next test checks. No figure has both kinds.
    const others = await figure.locator('[role=img], svg, video, canvas, img:not([src^="shots/"]), source:not([srcset^="shots/"])').count();
    assert.equal(await mark.innerText(), others ? 'Design preview' : 'Screenshot');
  }
});

test('the screenshots are the pictures of the app in docs/findings/ui/views, pixel by pixel', async (t) => {
  const { page } = await open(t, {}, 'about:blank');
  const names = await readdir(join(site, 'shots'));
  assert.ok(names.length >= 2);
  for (const name of names) {
    const view = name.replace(/\.webp$/, '.png');
    const of = async (path, type) => `data:${type};base64,${(await readFile(path)).toString('base64')}`;
    const same = await page.evaluate(async (pair) => {
      const pixels = async (address) => {
        const image = new Image();
        image.src = address;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const [a, b] = await Promise.all(pair.map(pixels));
      return a.length === b.length && a.every((value, i) => value === b[i]);
    }, [await of(join(site, 'shots', name), 'image/webp'), await of(join(site, '../docs/findings/ui/views', view), 'image/png')]);
    assert.ok(same, `${name} is out of date: make it again with cwebp -lossless -z 9 docs/findings/ui/views/${view} -o site/shots/${name}`);
  }
});

test('[website] Limits are named', async (t) => {
  const { page } = await open(t);
  assert.match(await page.locator('.facts').innerText(), /Windows is experimental/);
  assert.match(await page.locator('#downloads').innerText(), /Windows\s+Experimental/);
  const missing = page.locator('#compare tbody', { hasText: 'Missing in bDownloader' });
  assert.ok(await missing.isVisible());
  const rows = await missing.locator('tr').evaluateAll((all) => all.slice(1).map((row) => [...row.cells].map((cell) => cell.innerText)));
  for (const feature of [/file hosts/, /DLC/, /reCAPTCHA and hCaptcha/, /Paid captcha/, /Remote control/, /Tray/, /Scheduled.*reconnect/, /HLS/, /Languages/]) {
    const row = rows.find(([name]) => feature.test(name));
    assert.ok(row, `${feature} is not named`);
    assert.match(row[2], /^No\b/);
  }
  assert.match(rows.find(([name]) => name === 'Windows')[2], /experimental/i);
});

test('[website] Nothing from other hosts', async (t) => {
  const { page, requests, problems } = await open(t);
  await scrollToEnd(page);
  assert.ok(requests.some((url) => url.endsWith('/fonts/archivo.woff2')), 'the font was not loaded');
  assert.deepEqual(requests.filter((url) => !url.startsWith(home)), []);
  assert.deepEqual(problems, []);
});

test('[website] Nothing stored', async (t) => {
  const { context, page } = await open(t);
  await scrollToEnd(page);
  assert.deepEqual(await context.cookies(), []);
  const stored = await page.evaluate(async () => ({
    cookie: document.cookie,
    local: localStorage.length,
    session: sessionStorage.length,
    databases: (await indexedDB.databases()).length,
    caches: (await caches.keys()).length,
    workers: (await navigator.serviceWorker.getRegistrations()).length,
  }));
  assert.deepEqual(stored, { cookie: '', local: 0, session: 0, databases: 0, caches: 0, workers: 0 });
});

test('[website] Small screen', async (t) => {
  const { page } = await open(t, { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  assert.equal(await page.evaluate(() => innerWidth), 360);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
  assert.deepEqual(await cutOff(page), []);
});

test('[website] Without JavaScript', async (t) => {
  // Playwright can still inspect a page whose own JavaScript is off.
  const { page } = await open(t, { javaScriptEnabled: false });
  const visible = (await page.locator('body').innerText()).replace(/\s+/g, '');
  const source = await page.locator('main :is(h1, h2, h3, p, li, dt, dd, th, td), footer :is(p, li)').evaluateAll((all) =>
    all.filter((e) => !e.closest('[role=img]')).map((e) => e.textContent.replace(/\s+/g, '')),
  );
  assert.ok(source.length > 100);
  assert.deepEqual(source.filter((text) => !visible.includes(text)), []);
  const links = await page.locator('a:not(.skip)').all();
  assert.ok(links.length > 8);
  for (const link of links) assert.ok((await link.isVisible()) && (await link.getAttribute('href')));
});

test('the page fits at other widths', async (t) => {
  for (const width of [320, 768, 1440]) {
    const { page } = await open(t, { viewport: { width, height: 800 } });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.deepEqual(await cutOff(page), [], `at ${width}`);
  }
});

test('the keyboard reaches each link once, in order, with a visible focus', async (t) => {
  const { page } = await open(t);
  const total = await page.locator('a').count();
  for (let index = 0; index < total; index += 1) {
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => {
      const e = document.activeElement;
      const box = e.getBoundingClientRect();
      return { index: [...document.querySelectorAll('a')].indexOf(e), outline: getComputedStyle(e).outlineStyle, seen: box.top >= 0 && box.bottom <= innerHeight };
    });
    assert.deepEqual(focus, { index, outline: 'solid', seen: true });
  }
});

test('the picture moves for at most 5 seconds, and not at all with reduced motion', async (t) => {
  const timed = (page) =>
    page.evaluate(() => document.getAnimations().filter((a) => a.timeline === document.timeline).map((a) => a.effect.getComputedTiming().endTime));
  const moving = await timed((await open(t, { reducedMotion: 'no-preference' })).page);
  assert.equal(moving.length, 4);
  assert.ok(moving.every((end) => end <= 5000), `${moving}`);
  const { page } = await open(t);
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
});

test('text has enough contrast in light and dark', async (t) => {
  for (const colorScheme of ['light', 'dark']) {
    const { page } = await open(t, { colorScheme });
    const weak = await page.evaluate(() => {
      const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const rgba = (colour) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = colour;
        ctx.fillRect(0, 0, 1, 1);
        return [...ctx.getImageData(0, 0, 1, 1).data];
      };
      const light = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
      const found = [];
      for (const e of document.querySelectorAll('body *')) {
        if (![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;
        let behind = e;
        while (behind && rgba(getComputedStyle(behind).backgroundColor)[3] < 255) behind = behind.parentElement;
        const [a, b] = [light(rgba(getComputedStyle(e).color)), light(rgba(getComputedStyle(behind ?? document.body).backgroundColor))];
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        if (ratio < 4.5) found.push(`${ratio.toFixed(2)} ${e.textContent.trim().slice(0, 30)}`);
      }
      return found;
    });
    assert.deepEqual(weak, [], colorScheme);
  }
});

test('a missing page is styled at any depth and leads home', async (t) => {
  const { page, problems, response, requests } = await open(t, {}, `${home}a/b/c`);
  assert.equal(response.status(), 404);
  assert.match(await page.locator('h1').innerText(), /missing/);
  const css = await page.locator('style').evaluate((e) => e.textContent);
  const hash = createHash('sha256').update(css).digest('base64');
  assert.ok((await page.content()).includes(`sha256-${hash}`), `the policy needs sha256-${hash}`);
  assert.equal(await page.locator('main').evaluate((e) => getComputedStyle(e).maxWidth === 'none' && e.clientWidth <= 608), true);
  assert.deepEqual(problems.filter((text) => !/404 \(Not Found\)/.test(text)), []);
  assert.ok(requests.every((url) => url.startsWith(new URL(home).origin)));
  await page.locator('a').click();
  assert.equal(page.url(), home);
});

for (const name of ['tutorial', 'guide', 'reference']) {
  test(`the plugin ${name} fits any screen, loads nothing from others, and needs no JavaScript`, async (t) => {
    for (const width of [320, 360, 768, 1440]) {
      const options = { viewport: { width, height: 800 }, javaScriptEnabled: false };
      const { page, requests, problems } = await open(t, options, `${home}plugins/${name}.html`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      assert.deepEqual(await cutOff(page), [], `at ${width}`);
      assert.deepEqual(requests.filter((url) => !url.startsWith(home)), []);
      assert.deepEqual(problems, []);
    }
  });
}
