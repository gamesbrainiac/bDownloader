# Design

## Engine
`bd.engine` decides and never acts. It is a state machine: events go in (bytes written, connection failed, time passed), and commands come out (open range, write, wait). That makes resume, retries and limits testable with a fake clock and no network. `apps/bdownloader` runs the commands.

## Segments
The first request asks for bytes from 0 and learns the size, the validator (`ETag` or `Last-Modified`) and whether ranges work. Only then does the engine split the rest. When a connection finishes, it takes half of the largest remaining segment, but never less than 1 MiB.

Data goes to `<name>.part` in the target folder, and progress to the state folder. Progress is recorded only after the data is flushed, so after a crash we repeat some bytes but never skip any. A running download flushes once a second, or after 32 MiB on a fast line, and always before it pauses, ends or the app closes. It goes on while the disk flushes, in a task of its own, until 128 MiB are written and not flushed. So on a line that is faster than the disk, a pause waits for at most that much. The list is saved at most once a second, so a kill repeats at most about 2 seconds of data, or up to 128 MiB more if the disk is slower than the line. The finished file is renamed into place.

**Few and large steps.** Each read wakes several threads, whatever it gets, so a connection collects up to 256 KiB before it is written (less with many connections: about 8 MiB for all together, but at least 64 KiB each). What a slow server has sent is written every 200 ms, so progress shows, and a pause or a kill loses little. When data comes more slowly than it is read, a connection waits up to 40 ms between reads, but never more than an eighth of the time that its body has taken, so small files are not late. `docker/headless/calls.mjs` counts the system calls for each MB and has a limit.

Blood's TLS reads one record of 16 KiB at a time, so HTTPS needs about 300 system calls for each MB, and HTTP 50.

## Backends
`bd.engine` defines one service, `Transfer`, because a package without host access cannot depend on one that has it. `bd.net` and `bd.curl` give it two layers:
1. **Native**: `http.Client.Reactor` with `tls.awslc`. TLS 1.3 only.
2. **Curl**: `bd.curl`. TLS 1.2 and later, and proxies.

Routing:
| Case | Backend |
|---|---|
| A proxy applies to the host | Curl |
| The native handshake fails with one of the three errors below | Curl, and for that host until the app closes |
| Everything else | Native |

Any other TLS error, such as a bad certificate, is final. It must never lead to a second try with curl, because that could turn a refused connection into an accepted one. 
The errors that lead to curl are `RequestError.Tls` with kind `Handshake` and exactly one of these details (see `docs/findings/tls.md`):
- `Alert { code: 70, at: ServerHello }` and `Protocol { rule: VersionDowngrade, at: ServerHello }`: the server has no TLS 1.3.
- `Alert { code: 40, at: ServerHello }`: a general refusal. Some TLS 1.2 servers send it, and sometimes a TLS 1.3 server does. The owner chose to try curl here too. It comes before any certificate, so it cannot hide a refused one.

Downloads set `total_ms: 0`, because Blood's default ends every request after 60 seconds.

Curl has certificate checks on and a minimum of TLS 1.2. An attacker on the network can force the fallback, but still needs a valid certificate.

`bd.curl` has a shim of six C functions around `curl_multi`. Blood waits for its sockets with `std.sys.Poll` and pulls the data, so C never calls into Blood and a slow disk slows the download instead of filling memory. Each transfer has its own task scope, because cancelling a task cancels its whole scope, and checks for cancellation on every turn. The proxy and the certificates are always set explicitly. Otherwise curl takes them from the environment. See `docs/findings/curl.md`.

The list of hosts that needed curl is kept in memory only, because it shows which sites the user visits.

## Saved state
JSON files with a version number, written to a temporary file, flushed and renamed. The previous good copy is kept. Before each save both copies are read, so that a damaged or newer one is never replaced, unless they are still exactly as this process left them. A database would be faster, but these files are small, easy to inspect and simple to recover.

## Fake host
`apps/fakehost` serves deterministic files and misbehaves on request: no ranges, changed file, cut connection, slow answer, TLS 1.2 only, wrong length. It runs in Docker, and is never part of a release.

## Test layers
- `transfers` and `queue`: acceptance with a fake `Transfer` and clock, plus container tests against the fake host for both backends
- `saved-state`: acceptance with the in-memory file system, plus a container test that kills the process at random moments
