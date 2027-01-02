# Benchmark against JDownloader

Is bDownloader as fast as JDownloader, and how much does it need for that?

```sh
bench/run OUT                                    # all of it: about 5 hours
bench/run OUT --quick --rounds 1                 # small files, to try the benchmark
BENCH_JD=standin bench/run OUT --quick --rounds 1   # without JDownloader: a small program takes its place
```

Both programs are measured **with their window**, as people use them: bDownloader is the app of `apps/bdownloader` (a release build, no
test plugins), each in a new installation.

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
| Until done | From the command that starts them until all files have their last names on the disk. From the first request, if a program asked before the command |
| Processor time | The kernel's counter for the program's container, until 2 seconds after the end |
| Display server | The same for the container of the X server, on its own and counted for nobody |
| Memory | What the programs hold themselves (`anon` and `shmem`, which has the pictures of a window), read 10 times a second. Without program files, libraries and downloaded files that the kernel keeps in memory, and without what the kernel holds for a program |
| Start | From the start of the program's container until it has its window, if it has one, and takes commands (`status`, or the API) |
| Downloaded twice | Killed half way through `large` on the slow network (250 MB, also in a quick run), 30 seconds after the links were handed over and so that the program can have saved its list, and started again: what the server sent, less the file's size. That includes what was still on its way at the kill |
| After a kill | Each program has 30 seconds from its new start to go on by itself. If it does not, start is pressed (`bdownloader start`, or `/downloadcontroller/start`), and the report says so. The time to the end counts from the first bytes after the new start, seen at the server. It is given up when nothing comes for 60 seconds, or after 10 minutes, and the report then has what is on the disk and what the program says about its downloads |
| Saved | What each had of its list after the kill: bDownloader's saved list; JDownloader's answer when it can first be asked after the new start |
| Idle | A minute with 0 and with 10,000 links that wait in the link grabber, after 30 seconds of rest. 3 rounds. Memory also with the program files and libraries that are in it (the sum of `Pss`). Afterwards the program must still run and have its links, and the server must not have been asked. A quick run has 1,000 links and says so |

Each file's SHA-256 is compared with the server's. A wrong file, fewer bytes from the server than the files have, a missing line in the
log or a network that is not as it should be is a problem in the report, and never a number. Neither program is given a hash to check
(the links have none), and time ends with the server's last byte, whether or not a program then writes to the disk for sure.

A line of the server's log is written when an answer ends. A program may leave a connection open after it has its files. Then the
front ends it, and the time ends with the last data that the server sent; the report says in how many runs.

## The desktop
Both programs show their window on the same X server (Xvfb, 1100 x 800, no window manager), with the same small system tray (`stalonetray`),
in a container of their own, from the image `bd-bench-desktop` (`Dockerfile`: the desktop of `docker/window`, and the Java of
`docker/jdownloader`). A desktop is ready only when the tray holds `_NET_SYSTEM_TRAY_S0`, where programs look for it; the tray's use is
counted with the X server's.

What we found without a tray (run 53333927191): JDownloader with its window stopped at a question of its own, "Tray isn't supported!",
and never answered its API, in every case. It went on only at the start after the one that showed the question. There is no graphics card, so
**they draw in software**: that costs processor time and memory which a graphics card takes over on a computer. What a program draws itself
(bDownloader with Vulkan) is counted as its own; what the X server does for it (much of Java's drawing) is not. Both windows are
900 x 600 if the program lets that be set; `results.jsonl` has what each had, and `OUT/pictures` has a picture of each.

A program stays open for all runs of a case, and the measured run comes after one that does not count, or after `cold`. Both programs
keep what they have downloaded in their lists.

## How links get there
| | bDownloader | JDownloader |
|---|---|---|
| Add links | `bdownloader add`, 200 at a time | `/linkgrabberv2/addLinks` |
| Let them start | `bdownloader start` | `/downloadcontroller/stop`, `/linkgrabberv2/moveToDownloadlist` and `/downloadcontroller/start` |
| Where the files go | The user's downloads folder, a new installation's choice | A folder for each run, by the API |
| Packages | One for each name, as the app makes them | One for each run |

The command line has no command for the download folder, the connections for each file or the files at once. None is needed here, as a new
installation has the numbers that are compared. `docker/app/build` has no release build, so `build` makes one from its workspace.

## What is part of a run
The links are handed over first, and both programs look at each. Then the server has to be quiet for a second: no open connection and no
new request. A connection that a look at a link left open is ended after 10 seconds, and a server that is not quiet after 30 fails the
case. Only then does counting begin, so that nothing from before is in a run's requests or bytes.

JDownloader's download controller stays on after a run and takes at once what is moved into its download list, so it is stopped before
the move. In run 53344733666 this had not been done: two cases failed, one with a file that had been asked for before the command and
one with a request too many. That this was the cause is likely, and not seen in JDownloader itself; `results.jsonl` now has the state it was
in (`was`). A program that still asks for a file before it is told to start is timed from that request, and the report says so.

## When a case fails
The log has the reason and every request of the attempt (time, method, path, Range, status, bytes), with what was done in between. The
case is tried once more in the same round, unless its program did not come up. The report names each repeated and each missing round and
why, and the rounds that the time did not allow. The run fails (exit 1) only if a case has fewer than 3 good rounds, or fewer than were
to have it if those were less than 3.

## When JDownloader's window does not come up
A case that fails then names the windows that the program shows besides its own.

```sh
bench/run OUT --only-start       # or the workflow's `only_start`: under 10 minutes, nothing is measured
node bench/pictures.mjs LOG DIR  # the pictures of the screen out of the run's log
```
Each way of `apps/jd-window.mjs` is started at once, and after 20, 60 and 120 seconds the log has its processes, ports, windows, what it
printed and wrote to its own logs, and at the end a small picture. `redact.mjs` takes out addresses, ids and tokens first. The way that
works is then `WAY` there. In a measuring run, a program that does not come up is left out after the first time.

## The networks
The server sends with CUBIC congestion control, and forgets what it learnt from earlier connections (`tcp_no_metrics_save`), as apps
often get each other's address. Delay, speed and loss are set with `netem` on what the server sends.

Before the cases, each network is measured from a new container. Its first request does not count: that first packet also asks for the
server's address (ARP), whose answer is delayed too, so a round trip would seem twice as long. With a limit, 8 connections run for
10 seconds together. Where packets are lost, one connection gets no more than 1448 bytes * sqrt(3/2) / (round trip * sqrt(loss))
(Mathis and others), which is 7.1 Mbit/s on `lossy`. So 8 connections must carry between 0.6 and 1.3 times 8 * that, and 32 must fill
the network (0.6 to 1.1 times 100 Mbit/s). **On `lossy`, an app's speed therefore also depends on how many connections it has**; the
report has the number.

**A round** has each case once, for three: bDownloader, JDownloader with the same connections, and JDownloader with its first settings.
In the first 3 rounds there is also JDownloader without a window, with the same connections. Each round begins with another of them. There are 10 rounds, or as many whole ones as fit into the time. The report has medians, the least and the
most, and calls one faster only if the middle halves of the runs do not overlap.

## What could be unfair, and what we did

### To JDownloader
| | |
|---|---|
| Java gets faster as it runs | The first run after a start is a case of its own (`cold`). Before the others comes a run that does not count |
| A limit on Java's memory changes speed and memory | None is set. Java then takes a quarter of the container's 2 GB at most |
| It looks at each link before it starts, as bDownloader does | That time is not in time, speed or processor time |
| It has no Internet, and may try to reach its servers | We cannot give it one: it would update itself, and the two would not have the same network. It can cost it time at the start and when idle |
| It has more features in the same process, such as its link grabber and its API | Nothing is done about it. Its memory and its start include them |
| The same number of connections is what *bDownloader* has at first: 3 files, 4 connections each | Its own first settings are measured too |
| We use its API to start, not its window | It costs it a few requests. Nothing is asked while it downloads |
| Java's drawing is partly done by the X server | Reported on its own. **This favours it** in processor time and memory |
| Its window could be larger, with more to draw | Both are set to the same size |
| It may not go on by itself after a kill | Start is pressed after 30 seconds, and its time counts from when it goes on |
| A limit on connections to one host could give it fewer than the other | With the same connections, that limit is switched off, as bDownloader has none at first |
| Our stand-in for trying the benchmark | The report says so on top, and never uses JDownloader's name for it |

### To bDownloader
| | |
|---|---|
| It draws in software, all of it in its own process | So does Java for its part. A computer with a graphics card does better than shown |
| The command to start is a process of its own in the app's container | Its start is in the time until done and, being short, in the processor time |
| It could not be given other settings | A new installation has those of the comparison |
| A new installation asks whether web pages may send links | It is not answered, so nothing is changed. The question stays in the window |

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

The programs do not have the same features: memory, start and idle are those of each as a whole.

## Where JDownloader is better
`report.md` names whoever needs less, in the same words for both. Do not leave out a case when publishing.

## To change something
- `apps/bdownloader.mjs` is the only file that knows how bDownloader is run. Its first lines say what an adapter has. It uses only the
  app's command line, and looks for its window.
- `apps/jdownloader.mjs` is the same for JDownloader, `cases.mjs` has the cases, and `server.mjs` the server and the networks.
- The workflow's rules are in `tools/workflows.mjs`.

## Tried, and not tried
Tried on Linux x86-64 with the stand-in, which has no window: every case on all three networks, with the real app. That machine's kernel has no `netem`, so a small program
outside the repository took its place there, which delays, limits and drops the server's packets in the same way.

Only a run on GitHub shows:
- **Why JDownloader's window did not answer** in the first run: `--only-start` is for that.
- **JDownloader's window:** whether an installation that was made without a screen opens it, what it is called and how large it is, and
  whether it asks something at its first start.
- **JDownloader's side.** Most of its API calls are as in `docs/findings/jdownloader/agent.mjs`, which was written for runs there. New are `isCollecting`, 1,000 and 10,000 links,
  the setting for connections and for the limit of each host, a second start after a kill, and what it says about its downloads.
- **Delay and loss with `netem` itself.** The script measures the networks first, and leaves out one that is wrong.
- How long a round takes, and how much the runs there differ.

Begin with a `quick` run of 1 round: it takes every path, and took about 25 minutes with building and installing (run 53344733666).

## How long the full run takes
**It will not have its 10 rounds.** This is worked out from the file sizes and the quick run, and no full run has been timed: each of the
first 3 rounds (with JDownloader without a window, and the idle measurements) takes about 55 minutes, and each later one about 30. No
round is begun that would not end within 290 minutes if it took as long as the longest so far, so expect **about 6 rounds**: rounds 7 to
10 are left out, and the report says so, and that fewer than 10 are too few to publish. JDownloader's first settings take the longest, as
one connection for each file is slow where packets are lost. Repeated cases cost more time. All 10 rounds would need about 6.5 hours, and a
job may run for 6.
