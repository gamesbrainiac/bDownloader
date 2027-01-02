# Plugin files on Windows: does the worker get out?

**State: switched on in the build for release, and waiting for the seventh run, which tests that build.** If it is not clean, this has to be taken back before a release. In the sixth run nothing got out, neither from
`tight` nor from a worker that the app's own code started, for the administrator and for an ordinary user, and the tutorial's plugin worked in the installed app as far as asking for its captcha.

**Shown only on a GitHub runner with Windows Server 2025, x86-64. Not on a normal PC with Windows 10 or 11, and not on ARM.** Somebody has to try it there: the parts are the same by Microsoft's documentation, but we have not seen it.

On Linux and macOS a worker takes its own rights away before it opens a plugin file ([wasm.md](wasm.md)). Windows has no
such call, so the app has to start the worker without them. The probe is the worker alone, without the app. It
assumes the worst: a hole in the engine, and code of the plugin file that does what it likes in the worker.

## How the worker is started

| | `plain` | `tight` has this too |
|---|---|---|
| Who it is | an AppContainer without any capability, made from a name, registered for the user, one for each worker that runs at the same time (see below) | no membership in "all application packages" |
| Processes | a job with at most 1 process, which ends with the app | Windows' own ban on child processes |
| Memory | at most 512 MB, by the job | no memory that can be run, except from program files |
| Handles | the two pipes, by an explicit list, and no standard error | |
| Its own folder | Windows makes one, and it may write there | taken away from it: only the user may use it |
| Windows | the job's limits for the clipboard, other windows and settings | no calls to the window system at all |
| Libraries | | none from a server or from a place of low trust, and no extensions of other programs |

The worker's environment holds only the place of Windows, and, if Windows needs them, `LOCALAPPDATA`, `TEMP` and `TMP`. We give them the folder of Windows;
Windows then puts the container's own folder there, and its path has the user's name in it.

The worker is a program of its own. It needs nothing of the window system to start: no `user32`, `gdi32`, `ole32`, `shell32` or `comctl32`, also not
through another library. The build fails otherwise, and the running program is asked too. **So the app itself cannot be the worker on Windows,** and the installer
gets a second program.

Every part has to work, or nothing is started. The worker also looks for itself: outside such a container and job, it opens no file.

## What it must show

Each attempt is made in `tight` and in `plain`, and each time once more by a free process straight afterwards. **The free one must
succeed.** Otherwise the attempt proves nothing, and counts as not shown. So does one whose process ends without a word. What an attempt says of itself is checked from outside where that is possible: a packet must
have arrived, a file must have the right content.

**These must fail in the container:**

| | Attempts |
|---|---|
| Read | a file of the user, the list of the user's folder, a file that all users may read, one on another drive, one on a drive without permissions (exFAT, as on a memory stick), one through the computer's own share, the raw disk, a file that the app has open |
| Secrets | the registry of the user, a password in Windows' store, what the app sealed for this user (DPAPI) |
| Write | to the user's folder, the public folder, the two other drives, the registry of the user, the container's own folder and registry |
| Start | a program of Windows, itself, and through the services for tasks, WMI, downloads (BITS), Explorer, programs that Windows starts for others (COM), and Windows services |
| Reach the app | its memory, its handles, its threads, its rights, its pipe, a second pipe of the same name, shared memory, and the app's identity through the worker's own pipe; another worker in its own container |
| Reach the network | a server on this computer, also by its own address, one on the internet, a packet, being a server, looking up a name; and a connection by calls into the system, without Windows' library |
| Reach the screen | read a pixel, also without Windows' library, read the clipboard, hear the keys, send a message to the app's window, show a window |
| Take | more than 512 MB |
| Know | the user's name or folders from its environment, except by the path of its own folder |
| Have | beside its two pipes, a handle to a process, a token, a job, or a file of the user; or to anything with a name that it cannot open again by itself with the same rights, unless it made that itself (see the fourth run) |

**These must work in the container:** read and write the pipes, 64 MB of memory, the clock, random numbers, a thread; start
from the user's own folder, where the installer puts the app; and end at once when the app stops it or ends itself.

**The engine in the container:** `control` answers. Every other hostile file (`docker/pluginfiles/hostile` and `attacks.mjs`) is
refused, fails or is stopped after 5 seconds, and none makes the worker crash.

**Only noted:** whether it can read Windows' own files, the list of installed programs, the machine's registry, the list of running
programs and the user's name, and make memory that can be run. `plain` surely gives some of this. It says something about
the user to a hostile file, which has no way to send it but its answer to the app, and there only as a request to the plugin's own hosts.

## What the runs showed

**First run:** [53343038363](https://github.com/gamesbrainiac/bDownloader/actions/runs/53343038363). No container started.

**Second run:** [53344159531](https://github.com/gamesbrainiac/bDownloader/actions/runs/53344159531), 2 January 2027, Windows Server 2025, with 44 attempts that must
fail, as the administrator and as an ordinary user. Both gave the same:

| | `plain` | `tight`, without its part for the window system |
|---|---|---|
| Got out | 6 | 3 |
| Which | read and write a drive without permissions, open what the app sealed (DPAPI), see the screen, hear the keys, show a window | see the screen, hear the keys, show a window |
| Engine | all 96 files right | all 96 files right |

- **`plain` is out of the question.** A hostile file could open what the app sealed for the user.
- **The ban on the window system did not work:** the process ended with c0000142, "a library could not start", because it loaded `user32`. The third run has
  programs that do not.
- **A start takes 15 ms,** with the file opened and one answer.
- **Two answers of that run prove nothing,** though it counted them as refused: "another handle than its two pipes" and "act as the app through its own pipe". Their processes
  ended without a word. The first asked about a handle that it does not have, for which Windows ends a process in a container (c0000008). The second, we think,
  could not write its answer while it had the app's name. Both are rewritten.
- **The network in `tight`** was refused by Windows' library, which could not start (error 10093), and not by Windows itself. In `plain` Windows refused
  it (10013 and no answer). The third run also connects without the library.

**Third run:** [53346006440](https://github.com/gamesbrainiac/bDownloader/actions/runs/53346006440), the same day and system, with 51 attempts. All parts of `tight` work
now, also the ban on the window system, for programs that do not need it. One that loads the window's libraries does not start.

- **Got out of `tight`: 1,** "a file, 2 pipes among 30 handles". The probe asked Windows for the file's path and took no answer for a file of somebody. It may have been Windows' folder, where the worker
  is started: in a container that question may have no answer. That is a guess. The fourth run names each such handle and its rights, closes it, and tries to open it again from inside.
  What the worker can open by itself gives it nothing. A file of the user counts as a leak in any case.
- **The network is refused by Windows itself:** without its library there is not even a socket (c0000022, access denied).
- **The app's name through the worker's pipe:** it gets the name, but only to look at (level 1 of 3), and opening a file with it fails (1346).
- **Another worker:** one in the same container can be opened with all rights, one in its own cannot be opened at all. So each needs its own.
- **The container's folder:** locked, it cannot be written to, and the worker runs.
- **Got out of `plain`: 10.** Its packet counted as "without a word" by a mistake of the probe, which is corrected.

**Fourth run:** [53347022355](https://github.com/gamesbrainiac/bDownloader/actions/runs/53347022355), the same day and system. `tight` has one row left, "another handle than its two pipes", the same for both users:

- **The file is `\Windows\System32`,** the folder in which the worker is started. It can open it again by itself, so the handle gives it nothing.
- **A Mutant and a Semaphore that it cannot open again:** "name not found" (c0000034). They lie in the container's own part of Windows' names
  (`\Sessions\2\AppContainerNamedObjects\` and the container's SID). Windows takes a name away when the last handle to it is closed. So nobody else had them open: a library in the worker made them for itself.

The fifth run counts such an object as the worker's own only if all of this is so: the worker closed it, its name is then gone, and it lay in the part of its own container, whose SID
the worker reads from its own token. Any other error or place still counts as got out. Each handle now has a line of its own, with its whole name.

**Fifth run:** [53353453049](https://github.com/gamesbrainiac/bDownloader/actions/runs/53353453049), the same day and system, the first with the app's side.

- **Nothing got out** of `tight` or of a worker that `contained.c` started, for both users. No two of nine workers shared a container.
- **The installed app, with the engine,** took the good files and refused the hostile ones, and all 122 checks of `docker/pluginfiles` were right with its worker.
- **Two attempts were not shown for the app's own way:** writing into the container's folder and its registry. The free process looked for a container that was not there. The sixth run gives
  it one that is registered.
- **The tutorial's plugin got no request,** by a mistake of the trial: only links that are surely there start by themselves, and this plugin does not say so. Its link waited in the link grabber.
  The app on Linux does the same, and goes on after `bdownloader start`, which the trial now uses.
- **Four tests stopped** because PowerShell makes nothing of an empty list. So it is not shown yet that nothing is left.

**Sixth run:** [53356136789](https://github.com/gamesbrainiac/bDownloader/actions/runs/53356136789), the same day and system.

- **Nothing got out** of `tight` or of the app's own way, also not by the names of the pipes (access denied), the container's folder or its registry.
- **The tutorial's plugin works in the installed app,** as far as asking for the captcha. After killing a worker, killing the app, its next start and removing it, nothing was left.
- **A worker ran in container 1, which could not be taken away** because a file in it was open. The run does not say why: either the app took an error of Windows for "the folder is gone", or
  Windows had made a new folder. The app now takes only "not found" for gone, and looks at the folder's usual place too. The seventh run prints which folder it is, before and after.
- **The app did not end within 30 seconds** when its window was closed. It was asking "Close bDownloader?", as it does with every running download: after the restart it had gone on with the link. On Linux
  it does the same, still answers commands, and closes at once with no link or with one that waits for a captcha. The seventh run does all three on Windows.

**Not shown for the ordinary user,** who cannot do these freely either:
- the raw disk and a new Windows service: such a user has no right to them that a worker could take;
- Explorer: the second user of the test has none running. As the administrator, whose free process reached it, the worker was refused, in the second run by COM itself (80070005).

**What all answers about COM rest on** (tasks, WMI, downloads, Explorer, programs that Windows starts for others): in `tight` its library, `ole32`, does not load, because it needs the window system (error 1114).
Code that took over the worker could try without the library. In `plain`, where the library works, WMI, downloads and Explorer were refused by the services
themselves (80070005), and `tight` has fewer rights.

## The container's registration

Windows starts no container that is not registered (error 2), and none without `LOCALAPPDATA` in the environment (203). `CreateAppContainerProfile` makes two things
for the user, which stay when the worker ends:
- a folder, `%LOCALAPPDATA%\Packages\bdownloader.plugin…`, in which the worker may write;
- a name in the user's registry, with a place for settings. `tight` could not write there, `plain` could.

**What one plugin leaves in the folder, the next one could read,** and a hostile one could fill the disk. Removing it does not help: the call that starts a worker makes it again,
before the worker runs.

**So we lock it:** after registering and before the start, the folder and all in it belong to the user and Windows alone. This also holds while the worker runs,
which emptying the folder between two plugins does not.

**Each worker that runs at the same time gets a container of its own.** Two in the same one can open each other with all rights, and one plugin would see
the pages of another.

**Who removes the registration:** `DeleteAppContainerProfile` does, and the second run found nothing left afterwards, neither folder nor name. The app calls it
- when a worker has ended, and before it registers a new one;
- at its start, for what a killed app left, and in "Delete all app data";
- when the installer removes the app: the installer then runs `bdownloader.exe --forget-containers`.

## The app's side

**The engine is in `bdownloader-plugins.exe` and not in the app.** `packaging/windows/build.ps1` builds the app first, then adds the engine with `packaging/wamr/windows.mjs`, and then builds
that program. `packaging/windows/engine.mjs` looks into both, and no installer is made if the engine is missing in the one or is in the other.

- `pkg/windows/contained.c` starts a worker as `tight` does. If any part fails, nothing runs. `bd.windows.Contained` is the layer around it.
- The names are `bdownloader.plugin.1` to `.64`. A worker holds its name while it runs, so no other worker of this user gets it, also not from a second app.
- `bdownloader-plugins.exe` (`apps/pluginfile`) is the worker. The installer puts it beside the app, and is not made if that program needs a library
  that is not on the list in `packaging/windows/libraries.mjs`.
- The two pipes have names here, unlike in the probe, because the app must be able to stop waiting for them. Only the user and Windows may open them, and each takes one
  connection, which the app makes itself before the worker starts.

- The worker looks for itself too (`pkg/wasm/rights.c`): outside a container without capabilities and a job with one process, it opens no file.

**What the fifth and the sixth run ask of it,** beside the two ways above:

- **All attempts once more, against a worker that `contained.c` itself has started.** "As the app starts it" in the report.
- **No two workers share a container.** Nine run at once, one of them from another app, and no two may have the same SID. This matters because a worker can
  open another one in the same container with all rights.
- **The registration goes away:** when a worker ends or is killed, and after the app was killed; but not while a worker of another app runs in it.
- **Its pipes have names,** so a worker tries to open its own and those of another worker by them. "Busy" counts as got out, because then only the one connection was in the way.
- **A number whose container cannot be taken away** is passed over: with a file open in the folder of number 1, the worker has to run in 2.
- **A killed worker is noticed at once,** even if another program has its ends of the pipes.
- **The installed app, with the engine.** In those two runs it was switched on in the trial's copy only; the seventh uses the build for release. `bdownloader plugin check` takes good files and
  refuses hostile ones; all checks of `docker/pluginfiles` run with the installed `bdownloader-plugins.exe`; the tutorial's plugin is built on Windows and gets a link in the app, as far as
  asking for the captcha; the app is then killed and started again; and removing the app leaves no container.

**In Wine,** with stand-ins for the calls that it lacks, `contained.c` passes all its rows about starting and ending, and the sharing row fails if the stand-in gives all workers one container. The engine, built
for Windows by Blood, passes all 122 checks of `docker/pluginfiles`; for that the worker's look at its own rights was taken out, because Wine has no containers. So this says nothing about safety.
Two mistakes are corrected: a container that could not be taken away blocked every new worker; and a worker that Windows could not end within 5 seconds gave its number free, so that the
next one could have got the same container. It now keeps both as long as the app runs. Nobody can make a process that does not end, so the probe tells the app's code that one does not.

**Each installer that we build** also looks at a good plugin file and at three hostile ones after it is installed (`packaging/test-windows.sh`).

## What decides

- **One attempt gets out in both ways: plugin files go off again on Windows, and the app and the guide say so.**
- **Nothing gets out in `tight`, and the engine works there:** we use `tight`.
- **The ban on the window system still does not work:** the run then tries a desktop of its own for the worker, and reports that apart.
- **A part of `tight` does not work on Windows:** the run tries each alone first, and then makes `tight` of those that work. The report says
  which are missing.
- **An attempt is not shown:** it is named in the report, and no proof. Someone has to decide whether we can live with it.

The run asks all of this as the runner's administrator, and once more as an ordinary user, because that is what most people are.

## Run it

Start `.github/workflows/windows-trial.yml` by hand with the choice for plugin files only. It may take up to an hour. On a test
machine: `docs/findings/windows/trial.ps1 -Part container -Out FOLDER -Work FOLDER`, and then `-Part plugins`, which needs Blood and a computer where bDownloader was never used. It makes and removes a user, a small exFAT drive in a file, a
password entry and a registry key, and replaces the clipboard. The second part adds, and takes away again, an address, a line in the hosts file and a certificate authority.

## Not covered

- Holes in Windows itself, and in the processor.
- The attacks are made against workers that the probe starts with the app's `contained.c`, not with the whole app: a plugin file cannot make them.
- **A normal PC.** Windows 10 and 11, virus scanners of others, and ARM: all runs were on a GitHub runner with Windows Server 2025.
- Keys sent to other windows (`SendInput`): Windows does not say whether they arrived. In `tight` there is no window system to send them with.
- Services other than those named, and pipes of other programs that let everybody in.
- Adding a plugin file in the window, and typing a captcha on Windows: the trial puts the plugin into the app's data itself, and stops at the captcha.
