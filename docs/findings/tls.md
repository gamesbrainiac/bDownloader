# TLS fallback (spike 2.1, P1F-201)

**The fallback can be made safe, but the design's rule is not complete.** "No TLS 1.3" shows up as three errors. Two are certain. The third, alert 40, is what an OpenSSL 1.0.2 server sends, and a TLS 1.3 server can send it too. Without it, old file servers fail. With it, curl is sometimes used for a server that has TLS 1.3, so **the owner has to decide**.

Checked on Linux x86-64 with Blood 0.0.30, against local servers with a throwaway CA.

## Results
Every error below is `http.ClientError.Request { kind, .. }`. In the `Tls` rows, `detail` is the text of a `tls.Error`.

| Server | `kind` | `detail` | Verdict |
|---|---|---|---|
| TLS 1.2 only or 1.1 only, OpenSSL 3, RSA and ECDSA | `Tls`, `Handshake` | `Error.Alert { code: 70, at: Phase.ServerHello }` | No TLS 1.3 |
| Answers with a TLS 1.2 or 1.1 ServerHello | `Tls`, `Handshake` | `Error.Protocol { rule: Rule.VersionDowngrade, at: Phase.ServerHello }` | No TLS 1.3 |
| OpenSSL 1.0.2, RSA and ECDSA | `Tls`, `Handshake` | `Error.Alert { code: 40, at: Phase.ServerHello }` | **Unclear** |
| TLS 1.3, but no key exchange group in common | `Tls`, `Handshake` | the same alert 40 | **Unclear** |
| TLS 1.3, no common ALPN protocol | `Tls`, `Handshake` | `Error.Alert { code: 120, at: Phase.ServerHello }` | Final |
| Expired certificate | `Tls`, `Expired` | `Error.Cert { fault: CertError.Expired, depth: 0 }` | Final |
| Unknown CA | `Tls`, `UnknownCa` | `Error.Cert { fault: CertError.UnknownIssuer, depth: 0 }` | Final |
| Wrong host name | `Tls`, `HostnameMismatch` | `Error.Cert { fault: CertError.NameMismatch, depth: 0 }` | Final |
| Closed during the handshake | `Tls`, `Closed` | `Error.Truncated { at: Phase.ServerHello }` | Final |
| Reset during the handshake | `Transport` | `Connection reset by peer` | Final |
| Refused connection | `Connect` | `Connection refused` | Final |
| No answer to the handshake | `Timeout { phase: Connect }` | | Final |

`TlsErrorKind.Handshake` alone is not enough, because it also covers alerts 40, 71 and 120. The caller has to compare `detail`. The snippet builds the expected text from typed `tls.Error` values, so a renamed variant does not compile.

## Is the rule safe?
Yes, for all three errors. They arrive in place of the ServerHello, before any certificate, so **none of them can hide a certificate that Blood refused**. A TLS 1.3 server with a bad certificate always gave `Error.Cert`.

A TLS 1.2-only server with a bad certificate does go to curl, because Blood never sees that certificate. Curl 8.5.0, with checks on and a minimum of TLS 1.2, refused it when it was expired, from an unknown CA or for another host. It also refused the TLS 1.1-only server. So safety rests on curl's certificate checks, and `bd.curl` needs tests for all of these cases.

Do not cap curl at TLS 1.2. An attacker can forge any of these errors, and curl should still be free to use TLS 1.3.

## Decision for the owner: alert 40
| Option | Effect |
|---|---|
| **Also try curl on alert 40 at `ServerHello` (recommended)** | Old servers work. Curl is sometimes used for a server that has TLS 1.3 but shares no group or cipher with Blood. That download would otherwise fail. |
| Only the two certain errors | Follows "only for sites below TLS 1.3" exactly. Servers on OpenSSL 1.0.2 fail. |

Servers that close or reset the connection when they see a TLS 1.3-only hello look the same as a network fault. Keep those final.

## Other things the design needs
- **Time limit:** `ClientTimeout.total_ms` is 60 s by default. By its documentation it covers the whole request, and `0` turns it off, so downloads need `0`.
- **Handshake timeouts** are reported as `TimeoutPhase.Connect`, the same as a slow connect.
- **Build host:** Blood downloads AWS-LC from `anoma.ly`. That host is blocked in this environment. The project's GitHub release has the same file, with the SHA-256 that Blood pins, and `fetch-awslc.sh` below uses it. Docker images built here need the same step.

## Also confirmed
- **Trust store:** a `std.sys.TlsRoots` layer replaces the system's. With the system store, the test server was refused as `UnknownIssuer`.
- **Private addresses:** refused by default with `RequestError.PrivateAddress`, and allowed by `with_allow_private_ips(true)`. Custom ports need no setting.
- **Range and streaming over TLS 1.3:** status 206, the right `Content-Range`, and the first 50 bytes arrived before the server sent the rest. A 20 MiB body streamed in full.

## Not checked
- macOS and Linux arm64.
- A public host. Blood's client cannot use the proxy here.
- Old servers other than OpenSSL 1.0.2, such as Windows Server.
- `bd.curl` itself. The curl results are from the command-line tool.

## Run it
Needs Blood 0.0.30, Clang, OpenSSL, curl and Node 22 on Linux x86-64. Node 8 is only there because it contains OpenSSL 1.0.2. Run this from the repository root:

```sh
export BLOOD_TOOLCHAIN=local
doc=$PWD/docs/findings/tls.md; dir=$(mktemp -d); export BLOOD_PKG_CACHE=$(mktemp -d)
mkdir "$dir/src" "$dir/node8"
awk -v d="$dir" '/^### `/{f=$2; gsub(/`/,"",f); next} /^```/{on=!on && f!=""; if(!on)f=""; next} on{print > (d "/" f)}' "$doc"
cd "$dir"
curl -fsSL -o node8.tgz https://registry.npmjs.org/node-linux-x64/-/node-linux-x64-8.17.0.tgz
echo "ce2bd14f911074a12981860a3dfeaf0d118011d48901af926bdf69789e39fca5  node8.tgz" | sha256sum -c -
tar xzf node8.tgz -C node8
sh fetch-awslc.sh
blood pkg lock && blood check && blood lint && blood build --dev -o probe
sh run.sh "$dir/probe" "$(command -v node)" "$dir/node8/package/bin/node"
```

### `package.blood`
```text
Package {
    name: "spike"
    entry: "spike.main"
    caps: [.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio]
    deps: [
        Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Dep { name: "tls", source: .Blood, caps: [.Fs] }
        Dep { name: "tls.awslc", source: .Blood, allow_ffi: true, caps: [.Fs, .Random] }
    ]
    grants: [
        Grant { via: ["http", "schedule"], source: .Blood, caps: [.Clock] }
        Grant { via: ["http", "tls.io"], source: .Blood, caps: [.Fs, .Net] }
    ]
}
```

### `src/spike.blood`
```text
namespace spike

/// The trust store under test: exactly the PEM file it is given, never the system's.
pub layer FileRoots(pem: Vec<u8>): std.sys.TlsRoots {
    fn system_roots() -> std.sys.RootSource fails { std.sys.IoError } {
        .Pem { bytes: std.bytes.Bytes.from_vec(pem.clone()) }
    }
}

/// Every name is this machine, so a wrong host name can be tried without DNS.
pub layer LocalLookup: http.HostLookup {
    fn resolve(_host: str) -> Vec<str> fails { http.FetchError } { ["127.0.0.1"] }
}

/// What a failed native request says about the server.
@derive(Eq, Show, Copy)
pub enum Verdict { NoTls13, MaybeNoTls13, Final }

pub fn verdict(err: http.ClientError) -> Verdict {
    let .Request { kind: .Tls { detail, .. }, .. } = err else { return .Final }
    // `detail` is the shown `tls.Error`. Building the texts from the typed values keeps them in step.
    let at: tls.Phase = .ServerHello
    if detail == std.text.show(tls.Error.Alert { code: 70, at })
        || detail == std.text.show(tls.Error.Protocol { rule: .VersionDowngrade, at }) { return .NoTls13 }
    if detail == std.text.show(tls.Error.Alert { code: 40, at }) { return .MaybeNoTls13 }
    .Final
}

fn probe(url: str) needs { http.Client, std.sys.Stdio } fails { http.ClientError, http.InvalidHeader, std.sys.IoError } {
    let req = http.ClientRequest.get(url)
        .with_header("Range", "bytes=100-299")?
        .with_timeout(http.ClientTimeout { connect_ms: 1_500, headers_ms: 1_500, total_ms: 4_000, idle_ms: 1_500 })
    let opened = http.Client.open(req)?
    let range = opened.header("content-range") ?? "none"
    let (status, _, body) = http.OpenedResponse.into_parts(move opened)
    defer http.Client.close_body_quiet(move body)
    let got: u64 = 0
    let sizes = ""
    loop {
        let chunk = http.Client.read_body(mut body, 65_536)?
        got += chunk.data.len()
        if sizes.len() < 40 { sizes.push("${chunk.data.len()} ") }
        if chunk.done { break }
    }
    std.sys.Stdio.write_out("  HTTP $status, $got bytes, first reads: ${sizes}bytes, content-range: $range\n")?
}

pub fn main() fails { std.sys.IoError } {
    provide { std.sys.Host, std.tasks.PoolTasks } {
        let args = std.os.args()
        let pem = std.sys.Fs.read(args[0])?
        let config = http.ClientReactorConfig.default().with_allow_private_ips(args[1] == "private")
        provide { FileRoots(pem), LocalLookup, tls.awslc.Sys, tls.awslc.Live, http.Client.Reactor(config) } {
            for url in args[2..args.len()] {
                try { probe(url)? } catch {
                    http.InvalidHeader.EmptyName
                    | http.InvalidHeader.BadNameByte { .. }
                    | http.InvalidHeader.BadValueByte { .. }
                    | http.InvalidHeader.EmptyBearerToken => std.sys.Stdio.write_out("  bad header\n")?
                    std.sys.IoError { kind, path } => fail std.sys.IoError { kind, path }
                    err => {
                        let .Request { kind, .. } = err else {
                            std.sys.Stdio.write_out("  response error\n")?
                            continue
                        }
                        std.sys.Stdio.write_out("  ${std.text.show(kind)}  => ${std.text.show(verdict(err))}\n")?
                    }
                }
            }
        }
    }
}
```

### `servers.cjs`
```js
// Starts one local server per case and prints "name port". Runs under Node 22 (OpenSSL 3) and Node 8 (OpenSSL 1.0.2).
'use strict'
const tls = require('tls'), https = require('https'), net = require('net'), fs = require('fs')
const [dir, set] = process.argv.slice(2)
const pair = n => ({ key: fs.readFileSync(`${dir}/${n}.key`), cert: fs.readFileSync(`${dir}/${n}.pem`) })
const body = Buffer.alloc(1000, 'x')
const big = Buffer.alloc(20 * 1024 * 1024, 'y')
const reply = (req, res) => {
  if (req.url === '/big') return res.end(big)
  const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '')
  if (!m) return res.end(body)
  const part = body.slice(+m[1], +m[2] + 1)
  res.writeHead(206, { 'Content-Range': `bytes ${m[1]}-${m[2]}/${body.length}`, 'Content-Length': part.length })
  res.write(part.slice(0, 50)); setTimeout(() => res.end(part.slice(50)), 50)
}
const up = (name, server) => { server.on('tlsClientError', () => {}); server.listen(0, '127.0.0.1', () => console.log(name, server.address().port)) }
const web = (name, cert, opts) => up(name, https.createServer(Object.assign(pair(cert), opts), reply))
const raw = (name, onHello) => up(name, net.createServer(s => { s.on('error', () => {}); s.once('data', d => onHello(s, d)) }))
const alert = code => Buffer.from([0x15, 3, 3, 0, 2, 2, code])
// A ServerHello with no supported_versions: what an old server sends if it accepts the ClientHello.
const hello = (version, suite) => {
  const b = Buffer.concat([Buffer.from([3, version]), Buffer.alloc(32, 7), Buffer.from([0]), suite, Buffer.from([0])])
  const h = Buffer.concat([Buffer.from([2, 0, 0, b.length]), b])
  return Buffer.concat([Buffer.from([0x16, 3, version, 0, h.length]), h])
}
if (set === 'old') {
  for (const c of ['rsa', 'ecdsa']) web(`old-openssl-1.0.2-${c}`, c, {})
} else {
  for (const c of ['rsa', 'ecdsa']) {
    web(`tls13-${c}`, c, { minVersion: 'TLSv1.3' })
    web(`tls12-only-${c}`, c, { maxVersion: 'TLSv1.2' })
    web(`tls11-only-${c}`, c, { minVersion: 'TLSv1.1', maxVersion: 'TLSv1.1', ciphers: 'DEFAULT@SECLEVEL=0' })
  }
  web('expired', 'expired', {}); web('unknown-ca', 'unknown', {})
  web('tls12-only-expired', 'expired', { maxVersion: 'TLSv1.2' }); web('tls12-only-unknown-ca', 'unknown', { maxVersion: 'TLSv1.2' })
  web('tls13-no-common-group', 'rsa', { minVersion: 'TLSv1.3', ecdhCurve: 'P-521' })
  web('tls13-client-cert-required', 'rsa', { minVersion: 'TLSv1.3', requestCert: true, rejectUnauthorized: true, ca: [] })
  web('tls13-wrong-alpn', 'rsa', { minVersion: 'TLSv1.3', ALPNProtocols: ['h2'] })
  raw('hello-tls12-aes-suite', s => s.write(hello(3, Buffer.from([0xc0, 0x2f]))))
  raw('hello-tls12-tls13-suite', s => s.write(hello(3, Buffer.from([0x13, 0x01]))))
  raw('hello-tls11', s => s.write(hello(2, Buffer.from([0xc0, 0x13]))))
  for (const a of [40, 47, 70, 71, 80, 112]) raw(`alert-${a}`, s => s.end(alert(a)))
  raw('eof-after-hello', s => s.end())
  raw('reset-after-hello', s => s.resetAndDestroy())
  raw('half-hello-then-eof', s => s.end(hello(3, Buffer.from([0xc0, 0x2f])).slice(0, 20)))
  raw('silent', () => {})
  raw('plain-http', s => s.end('HTTP/1.1 400 Bad Request\r\n\r\n'))
}
```

### `certs.sh`
```sh
#!/bin/sh
# Throwaway CAs and server certificates. $1 is an empty directory.
set -eu
cd "$1"
ca() { openssl req -x509 -newkey rsa:2048 -nodes -keyout "$1.key" -out "$1.pem" -days 30 -subj "/CN=$1" \
  -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign,cRLSign 2>/dev/null; }
leaf() { # name ca key-args days-args...
  name=$1 ca=$2 key=$3; shift 3
  # shellcheck disable=SC2086
  openssl req -newkey $key -nodes -keyout "$name.key" -out "$name.csr" -subj "/CN=localhost" 2>/dev/null
  printf 'subjectAltName=DNS:localhost\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nbasicConstraints=critical,CA:FALSE\n' > "$name.ext"
  openssl x509 -req -in "$name.csr" -CA "$ca.pem" -CAkey "$ca.key" -CAcreateserial -out "$name.pem" -extfile "$name.ext" "$@" 2>/dev/null
}
ca ca; ca otherca
leaf rsa ca rsa:2048 -days 10
leaf ecdsa ca "ec -pkeyopt ec_paramgen_curve:prime256v1" -days 10
leaf unknown otherca rsa:2048 -days 10
openssl req -newkey rsa:2048 -nodes -keyout expired.key -out expired.csr -subj "/CN=localhost" 2>/dev/null
mkdir -p db && : > db/index.txt && echo 01 > db/serial
printf '[ca]\ndefault_ca=d\n[d]\ndatabase=db/index.txt\nserial=db/serial\nnew_certs_dir=db\ndefault_md=sha256\npolicy=p\n[p]\ncommonName=supplied\n' > ca.cnf
openssl ca -batch -config ca.cnf -cert ca.pem -keyfile ca.key -in expired.csr -out expired.pem -notext \
  -startdate 20200101000000Z -enddate 20200201000000Z -extfile rsa.ext 2>/dev/null
```

### `run.sh`
```sh
#!/bin/sh
# Usage: run.sh <probe> <node22> <node8>. Prints one result per case.
set -eu
here=$(cd "$(dirname "$0")" && pwd); work=$(mktemp -d); pids=
trap 'for p in $pids; do kill "$p" 2>/dev/null || :; done; rm -rf "$work"' EXIT
sh "$here/certs.sh" "$work"
"$2" "$here/servers.cjs" "$work" new > "$work/new.ports" & pids="$pids $!"
"$3" "$here/servers.cjs" "$work" old > "$work/old.ports" & pids="$pids $!"
sleep 2
cat "$work/new.ports" "$work/old.ports" | while read -r name port; do
  echo "$name"; "$1" "$work/ca.pem" private "https://localhost:$port/f"
  # The same server as curl sees it, with the design's settings: checks on, TLS 1.2 or later.
  code=$(curl -sS --noproxy '*' -m 4 --tlsv1.2 --cacert "$work/ca.pem" -r 100-299 -o /dev/null -w '%{http_code}' "https://localhost:$port/f" 2>&1) || :
  echo "  curl: $(echo "$code" | tr '\n' ' ' | cut -c1-110)"
done
good=$(awk '/^tls13-rsa /{print $2}' "$work/new.ports"); old12=$(awk '/^tls12-only-rsa /{print $2}' "$work/new.ports")
echo wrong-host;  "$1" "$work/ca.pem" private "https://other.test:$good/f"
echo tls12-only-wrong-host;  "$1" "$work/ca.pem" private "https://other.test:$old12/f"
echo refused;     "$1" "$work/ca.pem" private "https://localhost:1/f"
echo private-address-default; "$1" "$work/ca.pem" default "https://localhost:$good/f"
echo system-store; "$1" /etc/ssl/certs/ca-certificates.crt private "https://localhost:$good/f"
echo curl-tls12-only-wrong-host; curl -sS --noproxy '*' -m 4 --tlsv1.2 --cacert "$work/ca.pem" --resolve "other.test:$old12:127.0.0.1" "https://other.test:$old12/f" 2>&1 | head -1
echo big-body; "$1" "$work/ca.pem" private "https://localhost:$good/big"
```

### `fetch-awslc.sh`
```sh
#!/bin/sh
# Puts Blood's pinned AWS-LC archive in $BLOOD_PKG_CACHE, from its GitHub release, for machines that cannot reach anoma.ly.
set -eu
sha=eca8d3abe9fdde789e2a13c6585b7289cbd0a63378c9756216a3efc41cf80597
slot=$BLOOD_PKG_CACHE/native/$sha; tmp=$(mktemp -d)
curl -fsSL -o "$tmp/a.tgz" https://github.com/anomalyco/awslc/releases/download/v5.19.0-1/awslc-5.19.0-1-linux-x64.tar.gz
echo "$sha  $tmp/a.tgz" | sha256sum -c -
mkdir -p "$slot"; chmod 700 "$BLOOD_PKG_CACHE" "$slot"
tar xzf "$tmp/a.tgz" -C "$slot" --strip-components=1
echo "$sha" > "$slot/.archive-sha256"; rm -r "$tmp"
```
