// Counts the system calls of a download for each MB. Each one costs processor time, and most of them wake another
// thread. It measures no time, so a busy machine changes little: waiting longer makes the reads larger.
//
//   node calls.mjs PROGRAM COUNTER CA FOLDER
//
// COUNTER is count-calls.c. Exit: 0 all passed, 1 too many calls, or a file is wrong.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';

const [program, counter, ca, folder] = process.argv.slice(2);
const MB = 1_000_000;
const block = Buffer.alloc(1 << 20);
for (let i = 0; i < block.length; i++) block[i] = (i * 31 + (i >> 8)) & 255;

// Sends a file of any size, and `rate` bytes a second in all, or as fast as it can with 0.
const serve = (rate) => {
  const slow = new Set();
  const write = (s, n) => {
    const at = s.at % block.length;
    const some = Math.min(n, block.length - at, s.end - s.at);
    s.at += some;
    const more = s.res.write(block.subarray(at, at + some));
    if (s.at === s.end) s.res.end();
    return more;
  };
  const server = http.createServer((req, res) => {
    const size = Number(req.url.split('/')[1]);
    const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '') ?? [, '0', ''];
    const s = { at: Number(from), end: to ? Math.min(Number(to) + 1, size) : size, res };
    res.writeHead(206, {
      'Content-Range': `bytes ${s.at}-${s.end - 1}/${size}`, 'Content-Length': s.end - s.at, ETag: '"1"', Connection: 'close',
    });
    res.on('close', () => slow.delete(s));
    if (rate) return slow.add(s);
    const go = () => { while (s.at < s.end) if (!write(s, block.length)) return res.once('drain', go); };
    go();
  });
  let last = Date.now();
  const timer = rate && setInterval(() => {
    // After a wait, it does not send more at once than a line would hold.
    const due = (Math.min(Date.now() - last, 50) * rate) / 1000;
    last = Date.now();
    const all = [...slow].filter((s) => s.at < s.end && s.res.writableLength < MB);
    for (const s of all) write(s, Math.max(1, Math.floor(due / all.length)));
  }, 1);
  return new Promise((ready) => server.listen(0, '127.0.0.1', () => ready({
    port: server.address().port, end: () => { clearInterval(timer); server.closeAllConnections(); server.close(); },
  })));
};

const sha256 = (size) => {
  const hash = createHash('sha256');
  for (let at = 0; at < size; at += block.length) hash.update(block.subarray(0, Math.min(block.length, size - at)));
  return hash.digest('hex');
};

const run = (command, args) => new Promise((done) => {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  child.stdout.on('data', (data) => { out += data; });
  child.on('close', (code) => done({ code, out }));
});

let failed = 0;
// The limits are generous: in 2026 it was about 50 and 145. Before data was collected, 850 and 2600.
for (const [name, rate, size, most] of [['as fast as it can', 0, 500 * MB, 300], ['100 Mbit/s', 12.5 * MB, 60 * MB, 700]]) {
  const server = await serve(rate);
  const at = `${folder}/${rate}`;
  mkdirSync(`${at}/files`, { recursive: true });
  writeFileSync(`${at}/links`, `user http://127.0.0.1:${server.port}/${size}/a.bin\n`);
  await run(program, ['add', `${at}/state`, `${at}/files`, `${at}/links`]);
  const { code, out } = await run(counter, [`${at}/calls`, program, 'run', `${at}/state`, ca, '0']);
  server.end();
  const calls = Math.round(Number(readFileSync(`${at}/calls`, 'utf8')) / (size / MB));
  const whole = code === 0 && out.includes('finished') &&
    createHash('sha256').update(readFileSync(`${at}/files/a.bin`)).digest('hex') === sha256(size);
  const good = whole && calls > 0 && calls <= most;
  if (!good) failed += 1;
  console.log(`${good ? 'ok  ' : 'FAIL'} ${name}: ${calls} system calls for each MB, at most ${most}${whole ? '' : '; the file is wrong'}`);
}
process.exit(failed ? 1 : 0);
