# Windows (trial 1.12, P7R-112)

**bDownloader can work on Windows.** Every package that had code then passes its tests there, except `bd.curl`, whose C shim does not compile yet. A window opens and draws, and Blood's network client, files and processes work. The whole app and its installer work too, as the fourth run showed. Plugin files run in a program of their own ([windows-plugins.md](windows-plugins.md)). All of this was tried on a GitHub runner with Windows Server 2025, and not on a PC with Windows 10 or 11. See also [the phase 7 design](../../openspec/changes/phase-7-release/design.md).

- **Run**: seen in [run 53153633818](https://github.com/gamesbrainiac/bDownloader/actions/runs/53153633818), on commit a593009, 1 January 2027. Windows Server 2025, x86-64, Blood 0.0.30, Clang 20.1.8, without a graphics card.
- **Second run**: [run 53201430136](https://github.com/gamesbrainiac/bDownloader/actions/runs/53201430136), on commit feae56e, the same system, for our own parts below.
- **Third run**: [run 53209253060](https://github.com/gamesbrainiac/bDownloader/actions/runs/53209253060), on commit ffe8378, the same system, for the whole app.
- **Fourth run**: [run 53223579668](https://github.com/gamesbrainiac/bDownloader/actions/runs/53223579668), on commit 7d3e09f, the same system, for the changes after the third, and the installer.
- **Fifth run**: [run 53227439779](https://github.com/gamesbrainiac/bDownloader/actions/runs/53227439779), the same system, for the mark of the internet, the tests of `bd.cli` and the memory.
- **Sixth run**: [run 53234943059](https://github.com/gamesbrainiac/bDownloader/actions/runs/53234943059), on commit 8259ed8, the same system, for the app's own marks and the memory after a crash. One test of `bd.control` failed, because it used paths of Linux. It is corrected, and tried only with Windows' rules forced on Linux.
- **The release workflow** builds, installs and removes the real app too: [run 53243813837](https://github.com/gamesbrainiac/bDownloader/actions/runs/53243813837). Since then the trial uses the same scripts (`packaging/windows`), and has not been run with them.
- **Read**: found in the sources of Blood 0.0.30 or the version after it, or in our own. Not tried.

## Results
| Part | Result | How we know |
|---|---|---|
| Toolchain | Blood's installer and the checked archive work, with the runner's Clang, Visual Studio tools and SDK. `blood toolchain install` does not work on Windows. | Run; the last point: read |
| Whole workspace | `blood check` and `blood lint` pass, Haemoglobin's package included. The BDD tests were not tried: Haemoglobin does not run there. | Run |
| Unit tests | `bd.consent`, `bd.engine`, `bd.model`, `bd.net`, `bd.store` and the fake host pass, 129 tests in all. | Run |
| **`bd.curl`** | **`shim.c` does not compile**, because Microsoft's tools have no `pthread.h`. All 11 unit tests are refused, most likely for that reason: the log we have does not give it. | Run |
| **Waiting for curl's sockets** | **Blood's `Poll` takes only sockets that Blood opened**, and has no public way to add curl's. Removing `pthread.h` is not enough. | Read: `std/sys/pal/win/poll.blood`, `win_fd_table.blood` |
| DLLs | As Blood builds them, all programs need **`VCRUNTIME140.dll`**, and those with AWS-LC also **`VCRUNTIME140_1.dll`**. The app is built so that it needs neither, see below. | Run |
| Window | Opens in about half a second and is drawn, text in other scripts included, by our count of its colours. 105 MB of memory. Closes by itself. | Run |
| Screen readers | Find the controls by name and can press the button | Run |
| Waking the window | `Shell.fd` polls every 4 ms instead of waiting. Use `Shell.every`, which works. | Read: `blood_ui_watch_fd`, `DEGRADED_FD_WAIT_MS`. `every`: run |
| Notifications | None. File dialogs should work. | Read: `ui/desktop/README.md` |
| Credentials | Blood has no storage for them. **DPAPI and Credential Manager both work** through a small C file. Credential Manager takes at most 2,560 bytes: 2,561 failed. DPAPI refuses a changed file, and another user cannot open it. | Run; first point: read |
| Command line to app | No Unix sockets (`ENOSYS`). **A named pipe works**: another user gets "access denied", and the name cannot be taken while the app runs. | Run |
| Command line output | A desktop program has no console, so it cannot print there | Known Windows behaviour, not tried |
| File locks | Work, and end at once when the app is killed | Run |
| Rename over a file | Works, also when Blood or a program that shares the file has it open. **If a program keeps the file to itself, saving fails after about 75 ms**, also when that program closes it within a second. | Run |
| File modes | 0600 and 0700 change nothing. In the user's own folder, only the user, administrators and the system have access. | Run |
| File names | `NUL`, `a:b`, `what?` and names that end with a dot or space are refused. `con.txt` and paths over 260 characters work. | Run |
| Child processes | Pipes, stopping, killing and time limits work. What a worker started ends with it, and the worker ends when the app is killed. | Run |
| TLS 1.3 | Blood's client reaches github.com with AWS-LC and Windows' own certificates | Run |

| Program | Size |
|---|---|
| Window | 1.57 MB |
| Blood's HTTPS client | 2.80 MB |
| A C program with libcurl and AWS-LC, or with Schannel | 2.10 MB, 0.44 MB |
| The others | 0.14 to 0.50 MB |

**Untested:** `bd.accounts`, `bd.extract`, `bd.grabber`, `bd.importer` and `bd.secrets` were still empty in that commit, and `bd.plugin` had no tests. Another run has to cover them.

## Our own parts for Windows (task 1.13)
Written after the first run and tried in the second. "Wine" means only in Wine 9 on Linux, built with MinGW's libraries in the place of Microsoft's, which shows that the code works but not that Windows does the same.

**The second run found one fault in the app**: with 7-Zip installed, a good `.7z` was called damaged. 7-Zip for Windows ends its lines with CR LF and writes `\` between folders, and our reader of its listing expected neither. It is fixed, with a test, and the third run confirms it.

**In the third run the whole app works**, built with Microsoft's linker: 9.88 MB, and both `VCRUNTIME140` DLLs are needed. Its window opens after half a second and is drawn, commands get answers, a second start hands over its link, and it ends with 0 when the window is closed. What the run found, and what was done since. The fourth run confirms all of it, but for the two tests of `bd.cli`, which pass since the fifth:

- **The idle app used 3,188 ms of processor time in 10 s**, and 115 MB of memory. It looked for news 5 times a second, and the window drew itself after each look, here without a graphics card. Now the app wakes the window through Blood's window host, only if there is news. The same code, used on Linux for a trial, needs 20 ms in 20 s. The trial's limit is 200 ms in 10 s, and the fourth run measured 31 ms.
- **4 of 51 tests of `bd.extract` failed** because they gave Windows a listing as 7-Zip prints it on Linux. They now print as the system's 7-Zip does. With the Windows way forced on Linux, the old tests failed in the same 4 places and all 51 pass now, those about refused names included. The part `parts` also gave real names such as `NUL` and `a:b` to the check on Windows, and all were refused.
- **2 of 29 tests of `bd.cli` failed** because they expected the path of a Unix socket, which Windows does not have. They now name the system that they are about. That was not enough, as the fourth run showed: the longest path of a socket came from Blood, which says 0 on Windows, and the code calculated with it. Only these tests could get there. The code now has the length for each system.
- **12 tests of `bd.curl` were refused** for want of `curl/curl.h`. The part `packages` now uses the libcurl that the part `curl` built.
- **Two questions about saving over an open file always ended with "no"**, because they ask about Blood alone. They are notes now. The app's own way is tried in `parts`.

**In the fourth run the installer works.** The `.msi` installs without a question, the start menu and the `PATH` get the app and lose it again, the installed app downloads and unpacks, and the user's files stay when it is removed. One part of ours failed: **no file was marked as one from the internet**, because Blood refuses every path with a `:` after the drive. `windows.c` now opens the stream itself, and the trial shows Windows' error, the streams of the file, and the mark's content. The fifth run confirms it, for a file on a drive and on a server. Its question about a long path stopped, because PowerShell itself cannot read a stream there; it now reads the mark after the file was moved.

**Memory: 115 MB with an empty list.** The trial's window with only a few controls and no app behind it takes 104 to 106 MB, with the default renderer and with WARP. So about 10 MB are the app's, and the rest is Blood's window and what draws it, on a runner without a graphics card in both cases. What a computer with one needs is not known. In the fifth run the app had 115 MB in use and 130 MB reserved for itself alone, with 24 threads. The largest files that it had loaded were its own (10 MB), those of Windows' desktop (`windows.storage.dll` 8 MB, `SHELL32.dll` 7 MB) and `d3d10warp.dll` (6 MB), which draws in the place of a graphics card.

| Part | What it does | Tried |
|---|---|---|
| Credentials | `bd.windows.SealedStore`: one file for each account, encrypted by DPAPI with the account's name mixed in. `bd.secrets.Place.of(.Windows)` is now the system's store. | Run: kept, replaced and read again, not readable in the file, and a copy is useless to another user |
| Command line to app | `bd.windows.Pipe` and `listen`: a named pipe with the user's SID and the folder's hash in its name. Only this user may open it, and the command checks the pipe's owner before it sends anything. | Run: an answer of 100,000 bytes, eight commands at once, a second app, and the next app after a kill. The check of the owner with a second user: not tried. |
| Files in use | `bd.windows.PatientDisk` tries a rename or deletion again for 2 seconds if Windows says "access denied". It holds its thread, so never use it in the window's task. | Run: saved after 1.6 s, and "Permission denied" after 2.8 s |
| Workers | Started directly, without `/bin/sh`, and with an empty environment. Their memory limit is the one that `bd.worker.serve` sets itself. | Run: answers, hangs, too much memory |
| Plugin files | `bdownloader-plugins.exe` runs them, in a container without any rights. The app itself has no engine for them. [windows-plugins.md](windows-plugins.md) | Run |
| libcurl | `shim.c` no longer needs `pthread.h`. On Windows a transfer waits inside curl, 50 ms at a time, and holds a thread of the pool meanwhile. | Run: a download while 32 others wait, and all 32 stopped after 51 ms |
| 7-Zip | Only from `Program Files` or `Program Files (x86)`, where its installer puts it, and not from the `PATH` | Run: a fault, fixed since, see above. Wine: the fix. |
| Names in archives | Reserved names, `a:b`, the characters `<>"?*` and a pipe, and a dot or space at the end are refused, as what Windows cannot keep | Run |
| The data folder | The claim, a second start, and its name in other letter case | Run |
| Folders that the user chooses | On a drive (`D:\films`) or a server (`\\server\share`). Refused: relative ones, `\films`, `\\.\` and `\\?\`, and names that Windows reserves or changes. Folders in a `.crawljob` or from JDownloader follow the same rule for names. Before, every folder on Windows was refused. | Run: on `D:` and `\\localhost`, and the others are refused |
| Files from the internet | `bd.windows.mark_from_internet` writes `Zone.Identifier` with only "zone 3", and no link. The app calls it for downloads and for what it unpacks (`apps/bdownloader/own.blood`). | Run: the function. The app's own calls, for a download and an unpacked file, also in the installed app. |
| Deleting all app data | The app keeps its own claim open until the end. Blood asks Windows to remove an open file's name at once, which Windows 10 1809 and later can do on NTFS. | Run: nothing is left |
| The app | `apps/bdownloader/windows.blood` puts these parts together: credentials, the pipe, files in use, `%LOCALAPPDATA%\bdownloader` for the data. Other tasks wake the window with an event of Blood's window host, `blood_ui_post_event`. | Run |
| A crash | The crash watch gets the app's standard error through a pipe (`bd.windows.heard_by`). A crash file names Windows' exception, or the place for an error of our own program. The steps are only addresses, as the program has no symbols beside it. | Run: a program of the trial is heard, and the app leaves no file after a normal end. Wine: the whole app crashed on purpose and left the file |

**Before that, the whole app was linked** with MinGW's libraries and used in Wine 9: the commands, a second start, a download from a local server that came out identical, and the end. Two things were different from the real program, because Wine 9 and MinGW cannot do them: **nothing was shown**, as Wine has no Direct3D 12 for the window, so the test build waited in its place; and Blood's own TLS was left out. Without the change, the app says that no window could be opened, and ends with 2.

Two mistakes were found in this way and are fixed: the app could not make its data folder, and `plugin check` could not open a file by its full path.

**Output in a terminal.** Windows decides by a mark in the program file whether it gets a console. With the mark, a double click opens a black window beside the app. Without it, a terminal does not wait for the program and shows nothing of it. So the installer has the same program twice: `bdownloader.exe` without a console, and `bdownloader.com`, a copy in which `packaging/windows/console.mjs` has changed only that mark, one byte. A terminal takes the `.com` first if somebody types `bdownloader`, as with Visual Studio's `devenv.com`, and the installer puts the folder into the user's `PATH`. Started without a command, the `.com` starts the `.exe` and ends. We chose this and not a second small program, as the design had it: every command and its words are the same as elsewhere, and there is nothing else to build and to keep alike. It costs the size of the program once more on the disk. Tried in Wine: the commands, and starting the app with a link.

If the app cannot start at all, it says why only in a terminal. A double click then shows nothing.

## Left by the review
What [the review](review.md) found and is still open on Windows. The mark of the internet (finding 5) and the folders (finding 13) are done: `bd.windows.mark_from_internet` and `bd.store.folder_problem`.

- **No memory in a file after a crash** (finding 4). Windows Error Reporting can write the memory of a program that crashes, and can send it to Microsoft if the user's settings allow that. `bd_own_keep_memory` (`apps/bdownloader/own.c`) now keeps it away from the app, the crash watch and the workers:
  - **An error that no code handles**, such as memory that is not there: Blood's own handler writes where it happened and ends the process, so Windows does not get to it. Blood also sets the error mode for this. We set it too, so that it does not depend on Blood.
  - **`abort()`** in C code would start the report in a way that no handler sees. It now only ends the process, with code 3. The crash watch then hears nothing, so there is no crash file.
  - **A "fast fail"**, with which Windows or a check of the compiler ends a program whose heap or stack is damaged, cannot be caught by any program. There we only ask Windows to leave out what the heap holds (`WerSetFlags`). Whether it does that, the trial notes. `WerAddExcludedApplication` would help more, but leaves an entry in the registry, so it is not used.

  **The sixth run confirms it.** With dumps switched on, Windows wrote 9 to 10 MB of a small program's memory in all three ways. With our function it wrote none, not even after the fast fail. The app left none after the first two ways, and the crash watch heard of the first. We do not promise the third, since no program can rule it out.

## What the installer has to know
- **The program needs no DLL of Visual C++.** Blood always compiles for the DLL runtime (`-fms-runtime-lib=dll` in `compiler/emit/cc.blood`) and has no option for the static one. But the linker reads the variable `LINK`, and Blood passes it on. `New-StaticRuntime` in [`packaging/windows/functions.ps1`](../../packaging/windows/functions.ps1) uses it to put Microsoft's small static `libvcruntime.lib` and `libcmt.lib` into the program, while the universal C runtime stays a part of Windows. This is the only way that the app is built now: 10.03 MB instead of 10.00. `packaging/windows.sh` refuses a program that needs `VCRUNTIME140`. For the record: these libraries come with Visual Studio, so its licence applies to them. We could not read it from here.
- **Release builds need a processor with AVX2**, on every x86-64 system and not only Windows: Blood compiles for `x86-64-v3`. Without it the program would stop with an illegal instruction. `BLOOD_CPU` changes that. The release is built for `x86-64-v2` ([`packaging/windows/build.ps1`](../../packaging/windows/build.ps1)), as on Linux. Read: nothing here checks a Windows program for newer instructions, as `packaging/check.sh` does for Linux.

## libcurl
| | |
|---|---|
| Source | curl 8.24.0, `curl-8.24.0.tar.xz` from curl's GitHub release |
| SHA-256 | `fc2186817a3966cc99567da5d7284bcd5ed0538d654a634f666ebeeeebe4b174` (computed by us, not compared with a signature) |
| Licence | curl's own, `COPYING`, similar to MIT |
| TLS | The same AWS-LC 5.19.0 that `tls.awslc` links. Windows archive: `8abe41202f62287f19b816838cccf3aa258d0e39f399bf1a2a77abac702524b3` |

**Recommended:** build it from this source on every platform, against Blood's AWS-LC. Confirmed on Linux x86-64: [`options.cmake`](../../packaging/libcurl/options.cmake) gives a static library with only HTTP and HTTPS, and [`curl/probe.c`](windows/curl/probe.c) used it for a TLS 1.2 request. That also answers an open point in [curl.md](curl.md).

On Windows, the run built it with AWS-LC and with Windows' own TLS (Schannel). Both downloaded over TLS 1.2, with Windows' own certificates, and refused a certificate for another name. So AWS-LC can stay the only TLS library on every platform.

## Run it again
Start `.github/workflows/windows-trial.yml` by hand. It stops after an hour at the latest. The report is at the end of the log and in the run's summary, and the artifact `windows-trial` also has the pictures and logs, for 5 days.

| Part | Questions |
|---|---|
| `install` | Does Blood install and start? Which Clang and graphics does the runner have? |
| `parts` | Our own packages as the app uses them: credentials, also copied to another user, the pipe, saving while another program has the file open, the claim of the data folder, folders on another drive and on a server, the mark of files from the internet, a crash, names, long paths, archives with and without 7-Zip, workers, and deleting all app data. |
| `programs` | File locks, renames, long and odd file names, who can open a private file. Starting, limiting and killing a worker, also when the app itself is killed. The pipe and the encrypted credentials, each also tried by a second user. HTTPS with Blood's client. |
| `window` | Does a window open and draw, with the default renderer and with WARP? Can a screen reader find and press the button? How much memory? |
| `curl` | Does libcurl build, and refuse a wrong certificate? Does our shim compile? Does our curl package download, wait beside 32 others and stop, with that libcurl? |
| `container` | Only when asked for, and then alone: can a worker for plugin files get out of an AppContainer? [windows-plugins.md](windows-plugins.md) |
| `plugins` | After `container`: the release, installed, with good and hostile plugin files and the plugin of the tutorial |
| `app` | Does the whole app build? Does it open its window, answer commands, take the link of a second start, rest while nobody uses it, and end when its window is closed? Does it need no DLL that Windows may not have? Does Windows write its memory to a file when it crashes? Does it download to another drive, unpack there, and mark the files? It needs the libcurl of `curl`. |
| `msi` | Is the installer made of that app? Does it install without a question, with the start menu and the `PATH`? Does `bdownloader` print in a terminal and start the app? Does the installed app download and unpack? Does removing it leave the user's files and nothing else? It needs the program of `app`. |
| `packages` | `blood check` and `blood lint` for everything. Then each package alone: check, and unit tests in both engines. Does the fake host answer? The tests of `bd.curl` need the libcurl of `curl`. |

Each program's size and the DLLs it needs are in the report too. A question that fails does not stop the others. "Unknown" in the report means that the test itself failed.

The second user exists only during the run, with a random password that is never written down. The credentials are made up.

## Not covered
Nobody has looked at the pictures for this page: it relies on the run's own checks. Not tried: Windows 10 and 11 themselves (the runner is Windows Server 2025), a real graphics card, high-DPI screens, input methods, a machine without Visual Studio, virus scanners, and ARM.

### On your own machine
[`windows/trial.ps1`](windows/trial.ps1) needs PowerShell 7 and Blood, Clang, Visual Studio's C++ tools and CMake. Use a test machine: the `programs` part adds and removes a user, and the `app` part has Windows keep the memory of two programs that crash, and takes that setting back.

```bat
rem PowerShell sends usage data to Microsoft unless this is set before it starts.
set POWERSHELL_TELEMETRY_OPTOUT=1
pwsh -File docs/findings/windows/trial.ps1 -Part window -Out C:\trial\out -Work C:\trial\work
pwsh -File docs/findings/windows/trial.ps1 -Part report -Out C:\trial\out -Work C:\trial\work
```
