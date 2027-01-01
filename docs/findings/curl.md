# libcurl through FFI (spike 2.2, P1F-202)

**Yes.** Blood can stream a ranged GET through libcurl over TLS 1.2 and cancel it half way with no leaks. It needs six C functions and no callbacks into Blood. **Drive `curl_multi` from Blood**, not a blocking easy handle.

Checked on Linux x86-64 with Blood 0.0.30 and Ubuntu's libcurl 8.5.0 (OpenSSL 3.0.13), against local servers with a throwaway CA.

## Which way to drive it
Eight transfers got no answer from the server. The pool had two threads (`BLOOD_THREADS=2`).

| | `curl_multi`, polled by Blood | Blocking easy handle on a worker |
|---|---|---|
| Transfers running after 100 ms | 8 of 8 | 2 of 8 |
| Delay for another task | 0 ms | 2.6 s |
| Time to stop all eight | at most 1 ms | 1 s, when curl next calls its progress function |
| Extra C needed for a pull interface | None | A lock, a condition variable and a stop flag |

Blood waits with `std.sys.Poll`, which gives the thread back to the pool. A blocking C call keeps it.

## Shape of the shim
Each transfer has one opaque handle, with its own multi and easy handle. curl's callbacks stay in C and fill two bounded buffers.

| Function | What it does |
|---|---|
| `bd_curl_open(url, headers, proxy, ca)` | Starts a transfer, or returns `NULL`. Refuses line breaks and NUL in any value. |
| `bd_curl_step(h, buf, out)` | Never blocks. Returns `HEAD`, `DATA`, `DONE`, `FAILED`, or `WAIT` with curl's timeout. |
| `bd_curl_fds(h, out)` | The descriptors to watch before the next step |
| `bd_curl_head(h, buf)` | Status line and headers of the final response |
| `bd_curl_error(h, out, buf)` | curl code, certificate result, proxy error, CONNECT status and text |
| `bd_curl_close(h)` | Frees everything. Safe at any point. |

The Blood side is a `linear struct Transfer` with `open`, `next` and `close`, and uses no `std.Unsafe`. Callers use `defer Transfer.close(move t)`.

## Results

| Check | Result |
|---|---|
| Range over TLS 1.2 | 206, right `Content-Range`, 3,000,000 bytes, all correct |
| Redirect | 302 and `Location` returned, not followed |
| 30 cancels near half of 64 MiB | At most 2 ms each, same number of open descriptors, no leaks |
| Cancel during a 3 s name lookup | 0 ms (2.9 s without `CURLOPT_QUICK_EXIT`) |
| Slow reader of 64 MiB | The server stopped at 4 MiB, which was in socket buffers. The process stayed at 13 MB. |
| Server with TLS 1.1 only | Code 35, even with an OpenSSL config that allows it. It connects if the shim's minimum is lowered. |
| HTTP proxy | `CONNECT far.test:port`. Without the login: code 56 and CONNECT status 407. |
| `socks5h://` | The proxy got the name, not an address. With `socks5://`, curl looks the name up locally, so refuse that scheme. |

Certificate errors are all curl code 60. The second number tells them apart:

| Problem | `CURLINFO_SSL_VERIFYRESULT` |
|---|---|
| Expired | 10 |
| Unknown CA | 20 |
| Wrong host name | 1, with the reason only in the text |

Do not rely on the value 1. Treat any code 60 as a certificate failure, and use the number only to choose the message. Test these again with the release TLS library.

## Rules for `bd.curl`
- **Check for cancellation yourself.** `std.sys.Poll.wait` ends early when its scope is cancelled, but it does not fail. Without `std.tasks.scope_cancelled()` on every turn, the loop never ends.
- **One scope for each transfer.** `Task.cancel` cancels the whole enclosing scope, not one task.
- **Set the proxy even when there is none.** Otherwise curl reads `https_proxy` and `all_proxy` from the environment. Set `CURLOPT_NOPROXY` to `""` too, or `no_proxy` could bypass the user's proxy.
- **Clear `CURLOPT_CAPATH` and `CURLOPT_CAINFO`.** Otherwise curl also trusts the build's default directory. We saw it read `/etc/ssl/certs` even with our own CA given.
- **Register descriptors again before each wait.** curl can close one and get the same number back.
- **Do not cap TLS at 1.2.** Only the minimum is set.

## Limits
- curl older than 8.8 has only `curl_multi_fdset`, which fails for descriptors of 1024 and above. Newer versions use `curl_multi_waitfds`. The shim has both. The new path compiles against 8.24.0's headers, but only the old one ran.
- From 8.20, a cancelled lookup also needs `CURLMOPT_QUICK_EXIT`. The shim sets it, but that line has only been compiled, not run.
- After a cancelled lookup, one thread lives on until the system's lookup returns.
- Each transfer makes its own connection. Nothing is reused between segments.
- Each transfer holds about 320 KiB of buffers, plus curl's own.
- HTTP/1.1 only, which is what segmented downloads want.

## Linking for release (the recommendation)
**Build a static libcurl from a pinned, checksummed source, against the same AWS-LC archives that `tls.awslc` uses.** That leaves one TLS library to update.

- **Prefixed symbols should not be a problem.** The archives' headers include `boringssl_prefix_symbols.h`, which renames each call when curl is compiled. The libraries include TLS 1.2. Use the headers from the same archive, and never mix in system OpenSSL headers.
- **Version:** the newest release is 8.24.0. Anything from 8.20 has both newer functions above.
- **How it reaches Blood:** publish one archive for each target and list it in `Ffi.archives` with its SHA-256. List the same AWS-LC archive too. Blood stores archives by checksum, so both packages share one copy.
- **Keep:** HTTP, HTTPS, proxy, basic and digest login, IPv6, the threaded resolver.
- **Turn off:** every other protocol, HTTP/2, HTTP/3, cookies, HSTS, Alt-Svc, netrc, DNS-over-HTTPS, WebSockets, Negotiate, Kerberos, NTLM, AWS signing, MIME, zlib, brotli, zstd, libpsl, libssh2, libidn2.
- **Set:** `CURL_CA_BUNDLE=none`, `CURL_CA_PATH=none` and `CURL_DISABLE_OPENSSL_AUTO_LOAD_CONFIG=ON`. curl 8.24's CMake build has no single HTTP-only switch, so turn each protocol off by name.
- **Resolver:** do not use c-ares. The system's resolver follows VPN and macOS settings.
- **Names:** without libidn2, `bd.net` must turn international host names into their ASCII form.

If that build fails, use a static OpenSSL 3 for curl only. AWS-LC may also support fewer old TLS 1.2 ciphers than OpenSSL, so task 1.1 of phase 7 should try both against an old server.

## Built for release (P7R-101)
`packaging/libcurl/build` builds curl 8.24.0 from the pinned source against AWS-LC 5.19.0, after it checks
the SHA-256 and curl's signature. The release key is the one in Ubuntu's curl source package
(`debian/upstream/signing-key.asc`), because curl.se and daniel.haxx.se cannot be reached here.
On Linux x86-64, `scripts/net-test` runs the curl and route tests with this library, and they pass.

Two differences from Ubuntu's 8.5.0 needed a change in `shim.c`: built without netrc, curl does not know
`CURLOPT_NETRC`, and 8.24.0 refuses an empty CA blob.

`node tools/libcurl-check.mjs` refuses a release if curl's list (`curl-www`, `docs/vuln.pm`) has a
problem above "low" for the version. It does not cover AWS-LC.

`pkg/curl` itself still names the system's libcurl: `packaging/libcurl/link` changes a copy of it. Not
tried: Linux arm64, macOS, and a server that has only old TLS 1.2 ciphers.

## Not checked
- macOS and Linux arm64.
- Plain HTTP through a proxy, a proxy that is itself HTTPS, and a SOCKS5 login.
- AddressSanitizer inside libcurl. It covers Blood, the shim and every allocation, but Ubuntu's libcurl is not instrumented.

## Run it
```sh
apt-get install -y libcurl4-openssl-dev libclang-rt-18-dev curl python3-cryptography
export BLOOD_TOOLCHAIN=local   # with Blood 0.0.30 on PATH
docs/findings/curl/run.sh
```

It builds with `blood build --asan` and runs with `ASAN_OPTIONS=detect_leaks=1`. Each check must exit 0. One control leaves a transfer open on purpose, and the script stops if that leak is not reported. It then repeats the memory, cancel and pool checks without the sanitizer, because its own memory use hides the slow reader result. The script stops its own server.

[`curl_shim.c`](curl/src/curl_shim.c) and [`curl.blood`](curl/src/curl.blood) are the parts to start `bd.curl` from. `easy_shim.c` is only for the comparison.
