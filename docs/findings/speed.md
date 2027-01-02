# Where the time of a download goes

Measured on 2 January 2027 with the real app and its window, a release build, in the containers of `bench/`: 2 processors for the app, 2 for
the server. Each number is the middle of at least 5 runs in turn, with the lowest and highest in brackets. **Last byte** is from the first
request to the last byte that the server sent, which is the time in `bench/`'s report. **Done** is until all files have their names.

Two things differ from `bench/run`. This machine has no `netem`, so a small program holds back each packet that the server sends
(50 ms and 100 Mbit/s; 1% lost). `bench/`'s own check of the network passes with it. And the disk is fast here (32 MiB are flushed in 16 ms), so Docker
limits what the app may write: to 200 MB/s, or to 120 operations a second as on a hard disk.

## One file of 250 MB on a fast network

| | Last byte | Done | Processor |
|---|---|---|---|
| Fast disk | 0.36 s (0.33-0.37) | 0.50 s (0.46-0.50) | 0.50 s |
| 200 MB/s | 1.14 s (1.13-1.14) | 1.35 s (1.34-1.36) | 0.78 s |
| Fast disk, flushed only at the end (a trial) | 0.19 s (0.18-0.23) | 0.44 s (0.41-0.49) | 0.47 s |
| 200 MB/s, flushed only at the end (a trial) | 0.20 s (0.19-0.23) | 1.57 s (1.54-1.58) | 0.77 s |

The flushes are the whole difference. The app waits for the disk after each 32 MiB, and nothing is written or read in the meantime. Without
that, the last byte comes as fast as JDownloader's on GitHub (0.18 s). The file is not done sooner on a slow disk: all of it has to get there.

**Since then** the disk flushes beside the download, until 128 MiB are written and not flushed:

| | Last byte before | Now | Done before | Now |
|---|---|---|---|---|
| Fast disk | 0.36 s (0.33-0.37) | 0.23 s (0.22-0.26) | 0.49 s (0.46-0.52) | 0.36 s (0.34-0.38) |
| 200 MB/s | 1.15 s (1.13-1.33) | 0.70 s (0.68-0.70) | 1.34 s (1.34-1.48) | 1.35 s (1.34-1.36) |

Processor time and memory are the same. On the slow disk the app waits once 128 MiB are not flushed. A higher limit would bring the last byte
sooner and not the file, and a pause or a power cut would cost more.

## 50 files of 100 kB

| | Last byte | Done |
|---|---|---|
| 50 ms, 100 Mbit/s | 3.58 s (3.58-3.60) | 3.88 s (3.87-3.89) |
| The same, connections used again (a trial) | 2.36 s (2.34-2.39) | 2.55 s (2.52-2.57) |
| 50 ms, 100 Mbit/s, 120 disk operations a second | 6.86 s (6.75-7.05) | 7.31 s (7.12-7.61) |
| The same, connections used again (a trial) | 6.50 s (6.30-6.80) | 7.01 s (6.71-7.33) |

Three files run at a time, so there are 17 turns of about 210 ms. Each turn is:

- **about 200 ms of round trips:** one to connect, one for the request, and two more because a new connection begins slowly. A
  connection that is used again saves the first, and is already fast.
- **about 6 ms of saving and flushing** on the fast disk. A file costs 1.8 saves of the list and 6.2 flushes: two for each save, one for the file and one for its
  folder. Two saves come before the first byte is read: one for the name before the `.part` file is made, and one after. On the slow disk
  they take as long as the network.

The next file starts at once when one ends. Nothing is lost there.

With 1% lost packets the numbers of one build go from 1.9 s to 2.8 s, by which packets are lost. 5 runs cannot show a difference there.

## 1,000 files of 100 kB on a fast network

8.6 s (7.9-8.8), and 8.9 s of processor time: 9 ms for a file. The network is no limit here. **Half of the engine's processor time is
saving the list** (51% of the samples under `bd.runner.save`): each save writes all 1,000 downloads again, about twice for each file. So the
cost for a file grows with the length of the list.

**Since then** a save keeps the JSON of each download from the save before, and makes it again only for those that changed
(`pkg/store/texts.blood`). The file is the same to the byte. Measured in turn with the version before all changes here:

| 1,000 files | Before | Now |
|---|---|---|
| Last byte | 8.8 s (8.2-9.2) | 7.2 s (6.9-7.6) |
| Processor | 9.4 s (8.6-9.9) | 7.4 s (7.3-7.6) |

50 files stay as they were: 3.59 and 3.58 s, and 6.7 and 6.7 s on the slow disk. Saves are still about 40% of the engine's processor time with 1,000
files. Nearly all of that is now writing and flushing the whole file, and copying the list.

## Why connections are not used again

Blood's HTTP client sends a `GET` a second time by itself if a used connection breaks before the first byte of the answer
(`http` of Blood 0.0.30, `reactor_open_tls` and `fetch_retryable`). No setting turns that off, and the caller is not told. But each request needs a permit of its own, and
the server may have counted the first one. libcurl does the same unless it must open a new connection.

## What is left, and what it would take

- **Use connections again: 3.6 s to 2.4 s for small files.** It needs a client that says when a used connection broke, so that the engine can ask again with a
  permit of its own. `http.ClientReactorCore`, on which Blood's client is built, does: it only reports `OpenFailed { retryable_stale }`. We would have to write
  the task that drives it for all connections, in place of `http.Client.Reactor`. The other way is a setting in Blood for no second request. Open
  connections to a site would then stay for some seconds after a download, which the privacy test has to allow.
- **Write less for each save.** Only what changed could be added to a file beside the list, which is written anew now and then. That changes the format of the saved
  state, and what happens after a kill at each step.
- **Flush less, which is a trade.** The save before the `.part` file is made protects against a file that is left over. Without its two
  flushes a kill would still be safe, but after a power cut an empty `.part` file could stay in the user's folder.
