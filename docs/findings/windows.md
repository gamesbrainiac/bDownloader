# Windows (trial 1.12, P7R-112)

**bDownloader can work on Windows.** Every package that had code then passes its tests there, except `bd.curl`, whose C shim does not compile yet. A window opens and draws, and Blood's network client, files and processes work. Four parts need their own code, and the installer has to bring two DLLs: see [the phase 7 design](../../openspec/changes/phase-7-release/design.md).

- **Run**: seen in [run 53153633818](https://github.com/gamesbrainiac/bDownloader/actions/runs/53153633818), on commit a593009, 1 January 2027. Windows Server 2025, x86-64, Blood 0.0.30, Clang 20.1.8, without a graphics card.
- **Read**: found in the sources of Blood 0.0.30 or the version after it, or in our own. Not tried.

## Results
| Part | Result | How we know |
|---|---|---|
| Toolchain | Blood's installer and the checked archive work, with the runner's Clang, Visual Studio tools and SDK. `blood toolchain install` does not work on Windows. | Run; the last point: read |
| Whole workspace | `blood check` and `blood lint` pass, Haemoglobin's package included. The BDD tests were not tried: Haemoglobin does not run there. | Run |
| Unit tests | `bd.consent`, `bd.engine`, `bd.model`, `bd.net`, `bd.store` and the fake host pass, 129 tests in all. | Run |
| **`bd.curl`** | **`shim.c` does not compile**, because Microsoft's tools have no `pthread.h`. All 11 unit tests are refused, most likely for that reason: the log we have does not give it. | Run |
| **Waiting for curl's sockets** | **Blood's `Poll` takes only sockets that Blood opened**, and has no public way to add curl's. Removing `pthread.h` is not enough. | Read: `std/sys/pal/win/poll.blood`, `win_fd_table.blood` |
| DLLs | All programs need **`VCRUNTIME140.dll`**. Those with AWS-LC also need **`VCRUNTIME140_1.dll`**. | Run |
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

## libcurl
| | |
|---|---|
| Source | curl 8.24.0, `curl-8.24.0.tar.xz` from curl's GitHub release |
| SHA-256 | `fc2186817a3966cc99567da5d7284bcd5ed0538d654a634f666ebeeeebe4b174` (computed by us, not compared with a signature) |
| Licence | curl's own, `COPYING`, similar to MIT |
| TLS | The same AWS-LC 5.19.0 that `tls.awslc` links. Windows archive: `8abe41202f62287f19b816838cccf3aa258d0e39f399bf1a2a77abac702524b3` |

**Recommended:** build it from this source on every platform, against Blood's AWS-LC. Confirmed on Linux x86-64: [`curl/options.cmake`](windows/curl/options.cmake) gives a static library with only HTTP and HTTPS, and [`curl/probe.c`](windows/curl/probe.c) used it for a TLS 1.2 request. That also answers an open point in [curl.md](curl.md).

On Windows, the run built it with AWS-LC and with Windows' own TLS (Schannel). Both downloaded over TLS 1.2, with Windows' own certificates, and refused a certificate for another name. So AWS-LC can stay the only TLS library on every platform.

## Run it again
Start `.github/workflows/windows-trial.yml` by hand. It stops after an hour at the latest. The run's summary has the report, and the artifact `windows-trial` also has the pictures and logs, for 5 days.

| Part | Questions |
|---|---|
| `install` | Does Blood install and start? Which Clang and graphics does the runner have? |
| `programs` | File locks, renames, long and odd file names, who can open a private file. Starting, limiting and killing a worker, also when the app itself is killed. The pipe and the encrypted credentials, each also tried by a second user. HTTPS with Blood's client. |
| `window` | Does a window open and draw, with the default renderer and with WARP? Can a screen reader find and press the button? How much memory? |
| `curl` | Does libcurl build, and refuse a wrong certificate? Does our shim compile? |
| `packages` | `blood check` and `blood lint` for everything. Then each package alone: check, and unit tests in both engines. Does the fake host answer? |

Each program's size and the DLLs it needs are in the report too. A question that fails does not stop the others. "Unknown" in the report means that the test itself failed.

The second user exists only during the run, with a random password that is never written down. The credentials are made up.

## Not covered
Nobody has looked at the pictures for this page: it relies on the run's own checks. Not tried: Windows 10 and 11 themselves (the runner is Windows Server 2025), a real graphics card, high-DPI screens, input methods, a machine without Visual Studio, virus scanners, the installer with the real app, and ARM.

### On your own machine
[`windows/trial.ps1`](windows/trial.ps1) needs PowerShell 7 and Blood, Clang, Visual Studio's C++ tools and CMake. Use a test machine: the `programs` part adds and removes a user.

```bat
rem PowerShell sends usage data to Microsoft unless this is set before it starts.
set POWERSHELL_TELEMETRY_OPTOUT=1
pwsh -File docs/findings/windows/trial.ps1 -Part window -Out C:\trial\out -Work C:\trial\work
pwsh -File docs/findings/windows/trial.ps1 -Part report -Out C:\trial\out -Work C:\trial\work
```
