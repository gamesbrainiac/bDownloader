// Listens where the refused requests would go, runs the program given on the command line, and fails if
// anything connected.
import { spawn } from 'node:child_process';
import net from 'node:net';

let seen = 0;
const server = net.createServer((socket) => { seen += 1; socket.destroy(); });
// Every address of this container, for both versions of IP if it has them.
server.on('error', (error) => { console.error(`FAIL cannot listen: ${error.message}`); process.exit(2); });
server.listen(18080, () => {
  const [program, ...args] = process.argv.slice(2);
  spawn(program, args, { stdio: 'inherit' }).on('exit', (code) => {
    console.log(seen === 0 ? 'ok   nothing connected to a private address' : `FAIL ${seen} connections to a private address`);
    process.exit(seen === 0 ? code ?? 1 : 1);
  });
});
