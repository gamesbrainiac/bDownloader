// Servers that docker/fakehost does not have. Starts them, runs the program given on the command line
// with their ports in LAB_*, and exits as it does.
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';

const listen = (server) => new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)));
const quiet = (socket) => socket.on('error', () => socket.destroy());
const LOGIN = `Basic ${Buffer.from('me:p:w@/').toString('base64')}`;

// Answers with the request it got. /big sends 64 MiB, and /sent says how much of it has left.
let sent = 0;
const plain = http.createServer((req, res) => {
  if (req.url === '/big') {
    const chunk = Buffer.alloc(65536, 'x');
    res.writeHead(200, { 'Content-Length': 1024 * chunk.length });
    sent = 0;
    const more = () => {
      while (sent < 1024 * chunk.length) {
        sent += chunk.length;
        if (!res.write(chunk)) return void res.once('drain', more);
      }
      res.end();
    };
    return more();
  }
  if (req.url === '/sent') return res.end(String(sent));
  if (req.url === '/long-head') res.setHeader('X-Long', 'x'.repeat(100_000)); // more than the shim's 64 KiB
  const lines = [`${req.method} ${req.url}`];
  for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
  res.end(lines.join('\n'));
});

const silent = net.createServer(quiet); // accepts, and never says anything
const resets = net.createServer((s) => { quiet(s); s.once('data', () => s.resetAndDestroy()); });
const noise = net.createServer((s) => { quiet(s); s.once('data', () => s.end('this is not HTTP\r\n\r\n')); });

// An HTTP proxy that wants a login. Its answer to a CONNECT without one is 407.
const proxy = http.createServer((req, res) => {
  if (req.headers['proxy-authorization'] !== LOGIN) return res.writeHead(407).end('login first');
  http.get(req.url, { headers: { host: req.headers.host } }, (up) => up.pipe(res));
});
let connect = '';
proxy.on('connect', (req, client) => {
  quiet(client);
  connect = `${req.url} ${Object.keys(req.headers).sort().join(' ')}`;
  if (req.headers['proxy-authorization'] !== LOGIN) return client.end('HTTP/1.1 407 Login\r\nContent-Length: 0\r\n\r\n');
  const up = net.connect(Number(req.url.split(':')[1]), '127.0.0.1', () => {
    client.write('HTTP/1.1 200 OK\r\n\r\n');
    client.pipe(up).pipe(client);
  });
  quiet(up);
});
const said = http.createServer((req, res) => res.end(connect)); // the last CONNECT, without values

const env = { ...process.env };
for (const [name, server] of Object.entries({ plain, silent, resets, noise, proxy, said })) {
  env[`LAB_${name.toUpperCase()}`] = String(await listen(server));
}
const [program, ...args] = process.argv.slice(2);
spawn(program, args, { env, stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 1));
