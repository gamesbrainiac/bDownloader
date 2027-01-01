// TLS front on Node 8's OpenSSL 1.0.2, which has no TLS 1.3 and answers a TLS 1.3-only hello with alert 40.
'use strict'
const fs = require('fs'), net = require('net'), tls = require('tls')
const pem = fs.readFileSync('/certs/good.pem')
const server = tls.createServer({ key: pem, cert: pem }, client => {
  const host = net.connect(8080, 'fakehost')
  client.on('error', () => host.destroy())
  host.on('error', () => client.destroy())
  client.pipe(host).pipe(client)
})
server.on('tlsClientError', () => {})
server.listen(8449)
