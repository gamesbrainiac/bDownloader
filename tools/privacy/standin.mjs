// Stands in for bDownloader, which does not exist yet. `idle` and `crash` behave well; the others
// each send something, to prove that the harness notices. Names end in .test or .invalid.
//   node tools/privacy/standin.mjs <mode>
import { createSocket } from 'node:dgram';
import { lookup } from 'node:dns';
import { existsSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { connect } from 'node:net';

const CRASH_FILE = '/tmp/crash.log';
const [mode, ...rest] = process.argv.slice(2);
const stay = () => setInterval(() => {}, 1000);
const request = (url, done = () => {}) =>
  get(url, { timeout: 1000 }, done).on('error', done).on('timeout', function () { this.destroy(); });

const modes = {
  idle: stay,
  http: () => { request('http://probe-http.test/'); stay(); },
  ip: () => { connect({ host: '1.1.1.1', port: 443 }).on('error', () => {}); stay(); },
  udp: () => { const s = createSocket('udp4'); s.send('x', 9999, '198.51.100.7', () => s.close()); stay(); },
  dns: () => { lookup('probe-dns.test', () => {}); stay(); },
  shutdown: () => {
    process.on('SIGTERM', () => request('http://probe-shutdown.test/', () => process.exit(0)));
    stay();
  },
  // First run: crash and write a local file. Second run: idle. `crash-send` also reports it.
  crash: (send) => {
    if (!existsSync(CRASH_FILE)) {
      writeFileSync(CRASH_FILE, 'stand-in crashed\n');
      process.abort();
    }
    if (send) request('http://probe-crash-report.test/');
    stay();
  },
  'crash-send': () => modes.crash(true),
  canary: () => {
    const [name, port] = rest;
    lookup(name, () => {
      const s = createSocket('udp4');
      s.send('canary', Number(port), '192.0.2.1', () => s.close());
    });
  },
};

if (!modes[mode]) {
  console.error(`standin: unknown mode ${mode}`);
  process.exit(2);
}
modes[mode]();
