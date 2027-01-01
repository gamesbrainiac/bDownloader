// An HTTP proxy (3128), a SOCKS5 proxy (1080) and their shared log (8081: /log and /log/reset).
// An entry says whether the client sent a name, so the proxy looked it up, or an address.
'use strict'
const http = require('http'), net = require('net'), url = require('url')
let entries = []
const note = (proxy, method, host, port) =>
  entries.push({ proxy, method, host, port: +port, resolvedBy: net.isIP(host) ? 'client' : 'proxy' })

const join = (a, b) => {
  a.on('error', () => b.destroy())
  b.on('error', () => a.destroy())
  a.pipe(b).pipe(a)
}

const web = http.createServer((req, res) => {
  const to = url.parse(req.url)
  if (to.protocol !== 'http:') { res.writeHead(400); return res.end() }
  note('http', req.method, to.hostname, to.port || 80)
  const up = http.request({ host: to.hostname, port: to.port || 80, path: to.path, method: req.method, headers: req.headers, agent: false }, answer => {
    res.writeHead(answer.statusCode, answer.headers)
    answer.on('aborted', () => res.destroy())
    answer.pipe(res)
  })
  up.on('error', () => res.destroy())
  req.pipe(up)
})
web.on('connect', (req, client, head) => {
  const m = /^\[?(.*?)\]?:(\d+)$/.exec(req.url)
  if (!m) return client.destroy()
  note('http', 'CONNECT', m[1], m[2])
  const up = net.connect(+m[2], m[1], () => {
    client.write('HTTP/1.1 200 Connection established\r\n\r\n')
    up.write(head)
    join(client, up)
  })
  up.on('error', () => client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'))
})
web.listen(3128)

net.createServer(client => {
  let buffer = Buffer.alloc(0), greeted = false
  client.on('error', () => {})
  const read = data => {
    buffer = Buffer.concat([buffer, data])
    if (!greeted) {
      if (buffer.length < 2 || buffer.length < 2 + buffer[1]) return
      if (buffer[0] !== 5) return client.destroy()
      greeted = true
      buffer = buffer.slice(2 + buffer[1])
      client.write(Buffer.from([5, 0]))
    }
    if (buffer.length < 5) return
    const type = buffer[3]
    const length = type === 1 ? 4 : type === 4 ? 16 : type === 3 ? 1 + buffer[4] : -1
    if (buffer[1] !== 1 || length < 0) return client.destroy()
    if (buffer.length < 6 + length) return
    const raw = buffer.slice(4, 4 + length)
    const host = type === 3 ? raw.slice(1).toString()
      : type === 1 ? Array.from(raw).join('.')
        : raw.toString('hex').match(/.{4}/g).join(':')
    const port = buffer.readUInt16BE(4 + length)
    const rest = buffer.slice(6 + length)
    client.removeListener('data', read)
    client.pause()
    note('socks', 'CONNECT', host, port)
    // The log must say what the client sent, not what the name looks like.
    entries[entries.length - 1].resolvedBy = type === 3 ? 'proxy' : 'client'
    const reply = code => Buffer.from([5, code, 0, 1, 0, 0, 0, 0, 0, 0])
    const up = net.connect(port, host, () => {
      client.write(reply(0))
      up.write(rest)
      join(client, up)
    })
    up.on('error', () => client.end(reply(5)))
  }
  client.on('data', read)
}).listen(1080)

http.createServer((req, res) => {
  if (req.url === '/log/reset') entries = []
  else if (req.url !== '/log') { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ connections: entries }))
}).listen(8081)
