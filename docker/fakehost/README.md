# Fake file host

A file host for tests, never shipped. The code is `apps/fakehost`.

```sh
docker/fakehost/up      # build, start, wait (needs blood and Docker; or set FAKEHOST_BIN)
docker/fakehost/check   # start, try every fault and port with curl, remove
docker/fakehost/down    # remove containers, network and docker/fakehost/.run
```

## Paths

| Path | Answer |
|---|---|
| `/files/<size>/<name>` | `<size>` bytes, fixed by name and size, made while sent. `HEAD` works |
| `/sha256/<size>/<name>` | Their SHA-256 in hex (`?v=2` for the changed file) |
| `/redirect/<n>/<path>` | `n` answers of 302, then `/<path>`; the query is kept |
| `/log`, `/log/reset` | `{"peak","open","requests":[{"method","target","range","if_range","status"}]}` |
| `/health` | `ok` |

Files support one range (206, 416), `If-Range`, `ETag` and `Last-Modified`. Every answer has
`Connection: close`, so one request is one connection. `peak` is the most file requests open at once.

## Faults (query, joined with `&`)

Counts are per exact target (path and query), and start again after `/log/reset`.

| Query | Effect |
|---|---|
| `norange` | No `Accept-Ranges`; `Range` is ignored |
| `wholefile` | Says it accepts ranges, answers a range with 200 and the whole file |
| `noetag` | Only `Last-Modified` |
| `etag-after=N` | After N requests: another `ETag`, date and content (version 2) |
| `v=2` | Version 2 from the start |
| `cut=N` | Connection closed after N body bytes |
| `cut-times=K` | `cut` applies to the first K requests only |
| `promise=N` | `Content-Length` is N more than is sent |
| `nolength` | No `Content-Length`, no ranges; the end is the close |
| `delay=MS` | Wait before the headers |
| `rate=B` | B bytes a second |
| `429=N` | 429 while N or more requests for the target are open (this one included) |
| `503=N`, `retry=S` | The first N requests get 503 with `Retry-After: S` (default 1) |
| `status=C` | Status C, for example 404 |
| `html` | 200 with an HTML page instead of the file |
| `name=X` | `Content-Disposition: attachment; filename="X"` (X percent-decoded) |
| `token=X` | The same without quotes |
| `namestar=X` | `attachment; filename*=UTF-8''X` (X sent as written) |
| `longname=N` | A `.zip` name of N characters |
| `cd=X` | `Content-Disposition: X` (percent-decoded) |

An empty file is `/files/0/<name>`.

## Ports

On `127.0.0.1`. Inside the compose network (`bd-fakehost_default`) use the service name and its port.
Trust `docker/fakehost/.run/certs/ca.pem`, made anew by each first `up`.

| Host port | Inside | What |
|---|---|---|
| 18080 (`FAKEHOST_HTTP_PORT`) | `fakehost:8080` | Plain HTTP |
| 18443 | `tls:8443` | TLS 1.3 |
| 18444 | `tls:8444` | TLS 1.2 only |
| 18445 | `tls:8445` | TLS 1.1 only |
| 18446 / 18447 / 18448 | `tls:8446`.. | TLS 1.3: expired / unknown CA / wrong host |
| 18449 | `alert40:8449` | TLS 1.2 (OpenSSL 1.0.2); alert 40 to a TLS 1.3-only client |
| 18450 / 18451 / 18452 | `tls:8450`.. | TLS 1.2 only: expired / unknown CA / wrong host |
| 18128 | `proxy:3128` | HTTP proxy (`CONNECT` and plain) |
| 18180 | `proxy:1080` | SOCKS5 proxy |
| 18181 | `proxy:8081` | Proxy log: `/log`, `/log/reset` |

Proxy log entries are `{"proxy","method","host","port","resolvedBy"}`; `resolvedBy` is `proxy` when the
client sent a name, `client` when it sent an address. Through a proxy, name the target as the
compose network does (`https://tls:8443/...`). For a proxy that is down, use a port nothing listens on.
The names `localhost`, `fakehost`, `tls`, `alert40` and `127.0.0.1` are in the good certificate.
