// Servers that never say how long their answer is, and end it in different ways. Runs the program given on the
// command line with their ports in END_<name>, and exits as it does.
//
//   node ends.mjs CERT_AND_KEY PROGRAM ARGUMENTS...
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';

const pem = readFileSync(process.argv[2]);
const BODY = Buffer.alloc(100_000, 'x');
const HEAD = 'HTTP/1.1 200 OK\r\nConnection: close\r\n';
const CHUNK = Buffer.concat([Buffer.from(`${BODY.length.toString(16)}\r\n`), BODY, Buffer.from('\r\n')]);

const quiet = (socket) => socket.on('error', () => {});
const listen = (server) => new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)));

// Sends `bytes` after the request, and calls `end` once the client has had the time to read them.
const answer = (socket, bytes, end) => {
  quiet(socket);
  socket.once('data', () => socket.write(bytes, () => setTimeout(end, 200)));
};
const whole = Buffer.concat([Buffer.from(`${HEAD}\r\n`), BODY]);
const chunks = Buffer.concat([Buffer.from(`${HEAD}Transfer-Encoding: chunked\r\n\r\n`), CHUNK]);

const plain = (bytes, end) => listen(net.createServer((socket) => answer(socket, bytes, () => end(socket))));
const close = (socket) => socket.end();
const reset = (socket) => socket.resetAndDestroy();

// The TLS server is behind a front that passes everything on. So the front can end the connection in a way of
// which TLS knows nothing.
const secure = async (version, end) => {
  const fronts = new Map();
  const behind = await listen(tls.createServer({ key: pem, cert: pem, minVersion: version, maxVersion: version }, (socket) => {
    answer(socket, whole, () => end(socket, fronts.get(socket.remotePort)));
  }));
  return listen(net.createServer((client) => {
    quiet(client);
    const up = net.connect(behind, '127.0.0.1', () => {
      fronts.set(up.localPort, client);
      client.pipe(up).pipe(client);
    });
    quiet(up);
  }));
};
const notify = (socket) => socket.end(); // with TLS's close_notify
const cut = (_, client) => client.end(); // a proper end of TCP, without close_notify
const cutReset = (_, client) => client.resetAndDestroy();

const ports = {
  PLAIN_CLOSE: plain(whole, close),
  PLAIN_RESET: plain(whole, reset),
  CHUNKED_WHOLE: plain(Buffer.concat([chunks, Buffer.from('0\r\n\r\n')]), close),
  CHUNKED_CUT: plain(chunks, close),
  TLS13_NOTIFY: secure('TLSv1.3', notify),
  TLS13_CUT: secure('TLSv1.3', cut),
  TLS13_RESET: secure('TLSv1.3', cutReset),
  TLS12_NOTIFY: secure('TLSv1.2', notify),
  TLS12_CUT: secure('TLSv1.2', cut),
  TLS12_RESET: secure('TLSv1.2', cutReset),
};
const env = { ...process.env };
for (const [name, port] of Object.entries(ports)) env[`END_${name}`] = String(await port);
const [program, ...args] = process.argv.slice(3);
spawn(program, args, { env, stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 1));
