# Windows (trial 1.12, P7R-112)

**The trial has not run yet.** This page says what we expect from Blood's sources, and which questions the run answers. Nothing here ran on Windows.

From the sources, nothing makes Windows impossible. Four parts need their own code: credentials, the command line's connection, the libcurl shim, and a second program for the command line.

- **Read**: found in the sources of Blood 0.0.30 or the version after it. Not tried.
- **Confirmed**: we checked it ourselves on Linux, in the way given.

## What we expect
| Part | Expected | How we know |
|---|---|---|
| Toolchain | `blood-0.0.30-windows-x86_64.zip` exists and matches the release's checksum. Blood calls it experimental. | Confirmed: downloaded and checked |
| Installing it | `blood toolchain install` does not work on Windows. Blood's `install.ps1` does the job. | Read: `docs/guide/upgrading.md` |
| Building | Needs Clang 16 or newer, `lld-link`, Visual Studio's C++ tools and the Windows SDK | Read: `docs/windows-bootstrap.md` |
| Our trial programs | Blood accepts all six for Windows, as far as LLVM's intermediate code | Confirmed: `blood build --emit ir --target x86_64-pc-windows-msvc`. They were not linked. |
| DLLs | Programs need **`VCRUNTIME140.dll`**, which a fresh Windows may not have. The installer has to bring it. | Confirmed for `blood.exe` and `bdev.exe`, from their import tables |
| Window | Direct3D 12 and DirectWrite, so no wgpu. Without a graphics card it uses WARP, Windows' software renderer. | Read: `ui/win/d3d12_win.c` |
| Waking the window | `Shell.fd` cannot watch a file there, and polls every 4 ms instead. Use `Shell.every`. | Read: `blood_ui_watch_fd`, `DEGRADED_FD_WAIT_MS` |
| Screen readers | Supported, unlike on Linux | Read: `ui/win/uia_win.c` |
| Notifications | None on Windows. File dialogs work. | Read: `ui/desktop/README.md` |
| Credentials | **Blood has no storage for them on Windows.** Use DPAPI or Credential Manager through a small C file. | Read: `ui/desktop/README.md` |
| Command line to app | **No Unix sockets in Blood** (`ENOSYS`), and no named pipe server. A C file can make a pipe for one user. | Read: `std/sys/unix.blood` |
| Command line output | A desktop program has no console, so "the same program" cannot print there. It needs a second, small program. | Known Windows behaviour, not tried |
| File locks | Work, and end with the process | Read: `std/sys/pal/win/fs/io.blood` |
| Rename over a file | Works. If another program has the file open, it tries again for about 60 ms. | Read: `std/sys/pal/win/fs/rename.blood` |
| File modes | 0600 and 0700 set no permissions. The user's folder has to protect the files. | Read: no security settings in `std/sys/pal/win` |
| Flushing a folder | Does nothing, and gives no error | Read: `std.rt.win_sync` |
| Child processes | Start, stop and time limits work. A job object also stops what the child started. | Read: `std/sys/win_process/spawn.blood` |
| TLS 1.3 | `tls.awslc` has a Windows archive, and trust comes from Windows' root store | Confirmed: the archive's checksum. Read: `std/sys/pal/win/tls_roots.blood` |
| `pkg/curl/shim.c` | **Does not compile.** It needs `pthread.h`, `sys/select.h` and other POSIX headers, which Microsoft's tools do not have. | Read, in our own code |
| BDD tests | Haemoglobin does not run there | Owner's decision, in `openspec/config.yaml` |

## libcurl
| | |
|---|---|
| Source | curl 8.24.0, `curl-8.24.0.tar.xz` from curl's GitHub release |
| SHA-256 | `fc2186817a3966cc99567da5d7284bcd5ed0538d654a634f666ebeeeebe4b174` (computed by us, not compared with a signature) |
| Licence | curl's own, `COPYING`, similar to MIT |
| TLS | The same AWS-LC 5.19.0 that `tls.awslc` links. Windows archive: `8abe41202f62287f19b816838cccf3aa258d0e39f399bf1a2a77abac702524b3` |

**Recommended:** build it from this source on every platform, against Blood's AWS-LC. Confirmed on Linux x86-64: [`curl/options.cmake`](windows/curl/options.cmake) gives a static library with only HTTP and HTTPS, and [`curl/probe.c`](windows/curl/probe.c) used it for a TLS 1.2 request. That also answers an open point in [curl.md](curl.md).

The run builds it on Windows with AWS-LC, and with Windows' own TLS (Schannel) in case AWS-LC fails.

## What the run answers
Start **`.github/workflows/windows-trial.yml`** by hand. It takes at most an hour. GitHub offers that only once the file is on the default branch. The run's summary has the report, and the artifact `windows-trial` also has the pictures and logs, for 5 days.

| Part | Questions |
|---|---|
| `install` | Does Blood install and start? Which Clang and graphics does the runner have? |
| `programs` | File locks, renames, long and odd file names, who can open a private file. Starting, limiting and killing a worker, also when the app itself is killed. The pipe and the encrypted credentials, each also tried by a second user. HTTPS with Blood's client. |
| `window` | Does a window open and draw, with the default renderer and with WARP? Can a screen reader find and press the button? How much memory? |
| `curl` | Does libcurl build, and refuse a wrong certificate? Does our shim compile? |
| `packages` | `blood check` and `blood lint` for everything. Then each package alone: check, and unit tests in both engines. Does the fake host answer? |

Each program's size and the DLLs it needs are in the report too. A question that fails does not stop the others. "Unknown" in the report means that the test itself failed.

The second user exists only during the run, with a random password that is never written down. The credentials are made up.

## Results
Not run yet.

| Part | Result | Run |
|---|---|---|
| install | | |
| programs | | |
| window | | |
| curl | | |
| packages | | |

## Not covered
Windows 10 and 11 themselves (the runner is Windows Server 2025), a real graphics card, high-DPI screens, input methods, a machine without Visual Studio, virus scanners, the installer with the real app, and ARM.

## Run it
[`windows/trial.ps1`](windows/trial.ps1) needs PowerShell 7 and the tools in "Building". Use a test machine: the `programs` part adds and removes a user.

```powershell
docs/findings/windows/trial.ps1 -Part window -Out C:\trial\out -Work C:\trial\work
docs/findings/windows/trial.ps1 -Part report -Out C:\trial\out -Work C:\trial\work
```
