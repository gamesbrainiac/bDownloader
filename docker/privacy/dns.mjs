// The recorder: answers every DNS name with its own address and prints each query as a JSON line.
import { createSocket } from 'node:dgram';
import { networkInterfaces } from 'node:os';

const own = Object.values(networkInterfaces())
  .flat()
  .find((a) => a.family === 'IPv4' && !a.internal).address;
const print = (entry) => process.stdout.write(`${JSON.stringify(entry)}\n`);

// The name and the end of the first question, or undefined if the datagram is not a DNS query.
function question(data) {
  const labels = [];
  let at = 12;
  while (at < data.length && data[at] !== 0 && data[at] < 64) {
    labels.push(data.toString('latin1', at + 1, at + 1 + data[at]));
    at += 1 + data[at];
  }
  if (data.length < 17 || data[at] !== 0 || at + 5 > data.length) return undefined;
  return { name: labels.join('.'), type: data.readUInt16BE(at + 1), end: at + 5 };
}

const socket = createSocket('udp4');
socket.on('message', (data, from) => {
  const q = question(data);
  // Whatever arrives is recorded, DNS or not.
  print({ proto: 'dns', name: q?.name ?? '(unreadable)', type: q?.type ?? 0 });
  if (!q) return;
  const isA = q.type === 1;
  const head = Buffer.from([data[0], data[1], 0x81, 0x80, 0, 1, 0, isA ? 1 : 0, 0, 0, 0, 0]);
  const answer = isA
    ? Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 0, 0, 4, ...own.split('.').map(Number)])
    : Buffer.alloc(0);
  socket.send(Buffer.concat([head, data.subarray(12, q.end), answer]), from.port, from.address);
});
socket.bind(53, () => print({ ready: true }));
process.on('SIGTERM', () => process.exit(0));
