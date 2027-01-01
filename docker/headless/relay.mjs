// Passes connections on to a port of this device. It ends each one as the other side did: all data and then a
// proper close, or a reset. A file without a length depends on that, because only the close says that it is whole.
import net from 'node:net';

// `onData` gets each piece that the server sends. Resolves to the net.Server, which listens on a free port.
export const relay = (port, onData = () => {}) => new Promise((ready) => {
  const server = net.createServer((client) => {
    const upstream = net.connect(port, '127.0.0.1');
    upstream.on('data', onData);
    client.pipe(upstream);
    // At the end of `upstream`, this ends `client` once what is queued for it is sent. So do not destroy it
    // when `upstream` closes: a slow reader would lose the last bytes, and see a proper close.
    upstream.pipe(client);
    upstream.on('error', () => client.resetAndDestroy());
    client.on('error', () => upstream.destroy());
    client.on('close', () => upstream.destroy());
  });
  server.listen(0, '127.0.0.1', () => ready(server));
});
