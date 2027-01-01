// Checks relay.mjs with a reader that reads nothing until the server has closed the connection.
import net from 'node:net';
import { relay } from './relay.mjs';

let failed = 0;
const check = (name, ok, got) => {
  if (!ok) failed += 1;
  console.log(ok ? `ok   ${name}` : `FAIL ${name}: ${got}`);
};
const listen = (handler) => new Promise((ready) => {
  const server = net.createServer(handler);
  server.listen(0, '127.0.0.1', () => ready(server));
});

// The server sends small pieces until one is stuck in the relay, and then closes.
let client;
let sent = 0;
const slow = await listen((socket) => {
  socket.resume();
  const more = () => {
    if (client.writableLength > 0) return socket.end();
    sent += 10_000;
    socket.write(Buffer.alloc(10_000), () => setTimeout(more, 1));
  };
  more();
});
const through = await relay(slow.address().port);
through.on('connection', (socket) => { client = socket; });
const got = await new Promise((done) => {
  let bytes = 0;
  const reader = net.connect(through.address().port, '127.0.0.1');
  reader.pause();
  slow.once('connection', (socket) => socket.on('close', () => setTimeout(() => {
    reader.on('data', (data) => { bytes += data.length; });
    reader.on('close', () => done(bytes));
    reader.resume();
  }, 200)));
});
check('the relay gives a slow reader every byte', got === sent, `${got} of ${sent}`);

const broken = await listen((socket) => { socket.write('x', () => setTimeout(() => socket.resetAndDestroy(), 50)); });
const passed = await relay(broken.address().port);
const error = await new Promise((done) => {
  const reader = net.connect(passed.address().port, '127.0.0.1');
  reader.on('data', () => {});
  reader.on('error', (why) => done(why.code));
  reader.on('end', () => done('a proper close'));
});
check('the relay passes a reset on', error === 'ECONNRESET', error);
process.exit(failed === 0 ? 0 : 1);
