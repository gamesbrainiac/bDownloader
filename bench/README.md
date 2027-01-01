# Benchmark against JDownloader

Is bDownloader as fast as JDownloader, and how much does it need for that?

```sh
bench/run OUT                                    # all of it: about 5 hours
bench/run OUT --quick --rounds 1                 # small files, to try the benchmark
BENCH_JD=standin bench/run OUT --quick --rounds 1   # without JDownloader: a small program takes its place
```

The full run is `.github/workflows/benchmark.yml`, started by hand, because JDownloader's installer needs servers that we
do not reach elsewhere. `OUT` gets `results.jsonl`, a line for each result, and `report.md`. JDownloader is run unmodified, and its code
is not read.

## What is measured

| | Fast network | Slow: 50 ms a round trip, 100 Mbit/s | Lossy: 20 ms, 100 Mbit/s, 1% lost |
|---|---|---|---|
| `large` | 1 file, 5 GB | 1 file, 250 MB | 1 file, 100 MB |
| `small` | 1,000 files of 100 KB | the same | the same |
| `mixed` | 1 of 1 GB, 20 of 25 MB, 300 of 1 MB | 1 of 100 MB, 10 of 10 MB, 200 of 100 KB | as slow |

The design asks for 5 GB on each network. At 100 Mbit/s that is 7 minutes for each run, and the whole would not end in a job's 6 hours.

| Number | How |
|---|---|
| Time, speed | From the first request for a file to the last byte, **in the server's log**: the same clock and the same meaning for both |
| Until done | From the command to start until all files have their last names on the disk |
| Processor time | The kernel's counter for the app's container, until 2 seconds after the end |
| Memory | What the programs hold themselves, read 10 times a second. Without the files that the kernel keeps in memory |
| Start | From the start of the container to the first request for a file |
| Downloaded twice | Killed half way through `large` on the slow network, and started again: what the server sent, less the file's size |
| Idle | A minute with 0 and with 10,000 links that do not run, after 30 seconds of rest. 3 rounds |

Each file's SHA-256 is compared with the server's. A wrong file, a missing line in the log or a network that is not as it should be is a
problem in the report, and never a number.

**A round** has each case once, for three: bDownloader, JDownloader with the same connections, and JDownloader with its first settings.
Each round begins with another of them. There are 10 rounds, or as many whole ones as fit into the time. The report has medians, the least and the
most, and calls one faster only if the middle halves of the runs do not overlap.

## What could be unfair, and what we did

### To JDownloader
| | |
|---|---|
| Java gets faster as it runs | The first run after a start is a case of its own (`cold`). Before the others comes a run that does not count |
| A limit on Java's memory changes speed and memory | None is set. Java then takes a quarter of the container's 2 GB at most |
| It looks at each link before it starts, and bDownloader's side does not yet | That time is in `start`, but not in time, speed or processor time |
| It has no Internet, and may try to reach its servers | We cannot give it one: it would update itself, and the two would not have the same network. It can cost it time at the start and when idle |
| It has more features in the same process, such as its link grabber and its API | Nothing is done about it. Its memory and its start include them. **Measure again when bDownloader's app is whole** |
| The same number of connections is what *bDownloader* has at first: 3 files, 4 connections each | Its own first settings are measured too |
| We use its API to start, not its window | It costs it a few requests. Nothing is asked while it downloads |
| Our stand-in for trying the benchmark | The report says so on top, and never uses JDownloader's name for it |

### To bDownloader
| | |
|---|---|
| Its side is `docker/headless`, which ends when its list is done | Each run is a new process, and its start counts as part of its processor time. So `cold` and `repeated` are the same for it |
| It reads the saved list anew for each run | As above |
| It could not be given other settings | It has its own first settings in both comparisons |

### To both
| | |
|---|---|
| The server could be too slow | It has 2 processors of its own, and sends about 10 Gbit/s here. The report has the measured speed of each network |
| The disk could be too slow | The report has its speed. If it is near the speed of a case, that case compares disks, and its processor time still counts |
| Measuring takes processor time | It runs on the server's 2 processors, never on the app's |
| Our fake host closes each connection | HAProxy in front of it keeps them open, as real servers do |
| One takes a file that the other has left in memory | Each run has its own address and folder, and `sync` comes before it |
| Large packets hide losses | The kernel's joining of packets is off on the slow networks, and the script checks the size of the packets |
| Plain HTTP only | **Encryption is not measured.** JDownloader would have to be told to trust our test certificate. Both would need more processor time |
| A shared machine on GitHub | Rounds in turn, and the spread in the report. Compare only numbers of one run |

The numbers hold for Linux in a container without a window, and for direct links.

## Where JDownloader is better
`report.md` names whoever needs less, in the same words for both. Do not leave out a case when publishing.

## To change something
- `apps/bdownloader.mjs` is the only file that knows how bDownloader is run. Its first lines say what an adapter has. Change it when
  the app has its command line: then `warm` becomes true, and settings can be given.
- `apps/jdownloader.mjs` is the same for JDownloader, `cases.mjs` has the cases, and `server.mjs` the server and the networks.
- The workflow's rules are in `tools/workflows.mjs`.

## Tried, and not tried
Tried on Linux x86-64 with the stand-in: every case on the fast network, and on one with only a limit of 100 Mbit/s.

Only a run on GitHub shows:
- **JDownloader's side.** Most of its API calls are as in `docs/findings/jdownloader/agent.mjs`, which was written for runs there. New are `isCollecting`, 1,000 and 10,000 links,
  the setting for connections, and a second start after a kill.
- **Delay and loss.** The machine where this was written has a kernel without `netem`. The script measures the networks first, and leaves
  out one that is wrong.
- How long a round takes, and how much the runs there differ.

Begin with a `quick` run of 1 round: it takes every path in some minutes.
