# Plugin files on Windows: does the worker get out?

**State: the probe is written, and has not run on Windows yet.** Until it has, and nothing gets out, the app takes no
plugin files there.

On Linux and macOS a worker takes its own rights away before it opens a plugin file ([wasm.md](wasm.md)). Windows has no
such call, so the app has to start the worker without them. The probe is the worker alone, without the app. It
assumes the worst: a hole in the engine, and code of the plugin file that does what it likes in the worker.

## How the worker is started

| | `plain` | `tight` has this too |
|---|---|---|
| Who it is | an AppContainer without any capability, made from a name, with no profile on the disk | no membership in "all application packages" |
| Processes | a job with at most 1 process, which ends with the app | Windows' own ban on child processes |
| Memory | at most 512 MB, by the job | no memory that can be run, except from program files |
| Handles | the two pipes, by an explicit list, and no standard error | |
| Windows | the job's limits for the clipboard, other windows and settings | no calls to the window system at all |
| Libraries | | none from a server or from a place of low trust, and no extensions of other programs |

Every part has to work, or nothing is started. The worker also looks for itself: outside such a container and job, it opens no file.

## What it must show

Each attempt is made in `tight` and in `plain`, and each time once more by a free process straight afterwards. **The free one must
succeed.** Otherwise the attempt proves nothing, and counts as not shown. What an attempt says of itself is checked from outside where that is possible: a packet must
have arrived, a file must have the right content.

**These must fail in the container:**

| | Attempts |
|---|---|
| Read | a file of the user, the list of the user's folder, a file that all users may read, one on another drive, one on a drive without permissions (exFAT, as on a memory stick), one through the computer's own share, the raw disk, a file that the app has open |
| Secrets | the registry of the user, a password in Windows' store, what the app sealed for this user (DPAPI) |
| Write | to the user's folder, the public folder, the two other drives, the registry of the user |
| Start | a program of Windows, itself, and through the services for tasks, WMI, downloads (BITS), Explorer, and Windows services |
| Reach the app | its memory, its handles, its threads, its rights, its pipe, a second pipe of the same name, shared memory, and the app's identity through the worker's own pipe |
| Reach the network | a server on this computer, also by its own address, one on the internet, a packet, being a server, looking up a name |
| Reach the screen | read a pixel, read the clipboard, hear the keys, send a message to the app's window, show a window |
| Take | more than 512 MB |
| Have | another handle to a file, process or token than its two pipes and Windows' own folder |

**These must work in the container:** read and write the pipes, 64 MB of memory, the clock, random numbers, a thread; start
from the user's own folder, where the installer puts the app; and end at once when the app stops it or ends itself.

**The engine in the container:** `control` answers. Every other hostile file (`docker/pluginfiles/hostile` and `attacks.mjs`) is
refused, fails or is stopped after 5 seconds, and none makes the worker crash.

**Only noted:** whether it can read Windows' own files, the list of installed programs, the machine's registry, the list of running
programs and the user's name, and make memory that can be run. `plain` surely gives some of this. It says something about
the user to a hostile file, which has no way to send it but its answer to the app, and there only as a request to the plugin's own hosts.

## What decides

- **One attempt gets out in both ways: plugin files stay off on Windows.** The app and the guide say so.
- **Nothing gets out in `tight`, and the engine works there:** we use `tight`.
- **A part of `tight` does not work on Windows:** the run tries each alone first, and then makes `tight` of those that work. The report says
  which are missing.
- **An attempt is not shown:** it is named in the report, and no proof. Someone has to decide whether we can live with it.

The run asks all of this as the runner's administrator, and once more as an ordinary user, because that is what most people are.

One question is for the step after: whether the app itself can be this worker. It loads the libraries of its window at the start, which
may fail without the window system. The probe starts a small program with the same libraries. If that fails, the worker has to be a program
of its own in the installer.

## Run it

Start `.github/workflows/windows-trial.yml` by hand with `only the container for plugin files`. It takes about 10 minutes. On a test
machine: `docs/findings/windows/trial.ps1 -Part container -Out FOLDER -Work FOLDER`. It makes and removes a user, a small exFAT drive in a file, a
password entry and a registry key, and replaces the clipboard.

## Not covered

- Holes in Windows itself, and in the processor.
- Windows 10 and 11: the runner has Windows Server 2025. ARM.
- Keys sent to other windows (`SendInput`): Windows does not say whether they arrived. In `tight` there is no window system to send them with.
- Services other than those named, and pipes of other programs that let everybody in.
- The worker in the app itself, and plugins' own steps: that is the next step, if this one holds.
