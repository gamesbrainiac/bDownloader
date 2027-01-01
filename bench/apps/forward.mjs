// JDownloader's API answers only programs on its own machine. This runs in a container that shares its network, and lets
// the benchmark reach it from outside, without using JDownloader's processor time.
import { connect, createServer } from 'node:net';

createServer((from) => {
  const to = connect(3128, '127.0.0.1');
  from.pipe(to).pipe(from);
  for (const end of [from, to]) end.on('error', () => { from.destroy(); to.destroy(); });
}).listen(3129, '0.0.0.0');
