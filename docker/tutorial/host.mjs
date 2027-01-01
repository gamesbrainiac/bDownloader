#!/usr/bin/env node
// Two hosts on port 443, for ./run: github.com with the plugin SDK, and fakehost.test, which goes on to apps/fakehost.
//
//   node host.mjs GITHUB CERT KEY     GITHUB is a folder of tools/sdk-git.mjs
import { readFileSync } from 'node:fs';
import { request as ask } from 'node:http';
import { createServer } from 'node:https';
import { answer } from './sdk-git.mjs';

const [github, cert, key] = process.argv.slice(2);
createServer({ cert: readFileSync(cert), key: readFileSync(key) }, (request, response) => {
  if (request.headers.host === 'github.com') {
    answer(github, request, response);
    return;
  }
  const onward = ask({ port: 8080, method: request.method, path: request.url, headers: request.headers }, (from) => {
    response.writeHead(from.statusCode, from.rawHeaders);
    from.pipe(response);
  });
  onward.on('error', () => response.destroy());
  response.on('close', () => onward.destroy());
  request.pipe(onward);
}).listen(443);
