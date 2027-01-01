# Download engine

## Why
Everything else in bDownloader exists to feed the engine. It has to be fast, and it must never damage or lose a file.

## What changes
- Downloads over several connections, with resume after a pause, a crash or a lost network
- Pure-Blood networking over TLS 1.3, with libcurl for older servers and proxies
- A queue with limits, priorities and speed control
- State on disk that survives a crash
- A fake file host for tests

## Capabilities
### New capabilities
- `transfers`: getting one file correctly
- `queue`: deciding what runs, and how fast
- `saved-state`: surviving restarts and crashes

## Out of scope
- FTP, torrents, and streaming formats such as HLS
- TLS 1.1 and older
- Finding links in text or pages (phase 3)
- Any user interface (phase 6)

## Impact
Adds `bd.engine`, `bd.net`, `bd.curl`, `bd.store` and `bd.fakehost`. Depends on phase 1 and its spikes.
