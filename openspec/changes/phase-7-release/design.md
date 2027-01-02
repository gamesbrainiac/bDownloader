# Design

## Building
Linux archives are built in Docker, on both architectures. macOS is built by the release job, which runs only for a tag. Archives have the program, licences and a desktop entry for Linux. libcurl is linked in from a pinned, checksummed source, built with only HTTP, HTTPS and proxy support. That keeps the part that needs security updates small.

## Requirements on the user's system
For the website and the user guide too. `packaging/app/build` and the checks of `packaging/` hold the program to them.

| What | Linux |
|---|---|
| glibc | 2.35 or newer. The build refuses a program that needs more |
| Processor | x86-64-v2 (SSE4.2 and POPCNT, about 2009 and later; AVX is not needed), or arm64. `packaging/check.sh` refuses a release whose own code needs more |
| Graphics | A Vulkan driver and loader. Mesa's software driver is enough |
| Desktop | A Wayland or X11 session, and at least one font |
| Other | The system's CA certificates. 7-Zip to unpack 7z and RAR; the packages recommend it |

| Systems | Tried |
|---|---|
| Ubuntu 22.04 and 24.04, Debian trixie, Fedora 44, each on x86-64 and arm64 | All six cases of `packaging/test-app.sh`, in the release workflow ([run](https://github.com/gamesbrainiac/bDownloader/actions/runs/53226827848)) |
| Debian 12 | Not tried: by its glibc it should work |
| macOS 15, arm64 | The unsigned `.dmg` installs, the app starts and is removed, in the same run |
| Windows Server 2025, x86-64 | The `.msi` with the real app installs without a question, downloads a file byte for byte, has "experimental" in its window's name, and is removed, in the release workflow ([run](https://github.com/gamesbrainiac/bDownloader/actions/runs/53243813837)) |

**The old system's files, on both processors.** The build takes the headers and libraries of Ubuntu 22.04 (`packaging/app/Dockerfile`). Ubuntu's development packages have absolute links, which lead out of that folder into the build image; `packaging/app/sysroot-links` turns them inward. Without it, arm64 took the newer `libm`.

**Software graphics on processors without F16C** (before about 2012). Mesa's software driver lacks a feature there that Blood's shader asked for, and the window stayed black. `third_party/blood-ui/float16.patch` decodes 16-bit floats in the shader instead, and `docker/window/run` draws with such a processor pretended.

**Why not x86-64-v3,** Blood's default: it needs AVX2, and JDownloader runs without it. On a loopback server, x86-64-v2 used from 1% less to 8% more processor time than v3 for a download, within the spread of the runs. AWS-LC chooses its faster code when it runs.

## Installers
| Platform | Files | Built on |
|---|---|---|
| Linux x86-64, arm64 | `.deb`, `.rpm`, AppImage, `.tar.gz` | Docker |
| macOS arm64 | `.dmg` | GitHub runner |
| Windows x86-64, experimental | `.msi` | GitHub runner |

The packaging scripts take a built program, so they can be tested with a small stand-in before the app exists. `installers.yml` runs for a release tag or by hand, and stores the installers as artifacts of the run. It does not publish them: the owner does.

**Windows is experimental.** Haemoglobin does not run there, and Blood calls its own support experimental. Unit tests run on the GitHub runner. The installer's name, the website and the app say "experimental". The trial found nothing that cannot work ([findings](../../../docs/findings/windows.md)).

### What Windows needs (task 1.13)
| Part | Recommendation |
|---|---|
| Credentials | **DPAPI**, with the encrypted data in a file of `bd.secrets`. It has no useful size limit, while Credential Manager stops at 2,560 bytes for an entry, and one file is what Linux has too. Like Credential Manager, it does not protect against the user's own programs. If Windows cannot open the file any more, the app asks for the credentials again. Start from `secret.c` of the trial. |
| Command line to app | A **named pipe** that only the user may open, as in `pipe.c` of the trial. Its name must contain the user's SID, or two users could not both run the app. The client checks who owns the pipe before it sends anything. The trial's C code blocks while it waits, so it needs a thread of its own or a version that the app can poll. |
| libcurl shim | `InitOnceExecuteOnce` in place of `pthread_once`, and Windows' socket headers. **Blood cannot wait for curl's sockets on Windows**, so the shim waits itself with `curl_multi_poll`, at most 50 ms at a time so that cancelling stays quick. Each waiting transfer then holds a pool thread: measure this with many connections. |
| Command line program | A desktop program cannot print in a terminal. So the `.msi` has the program twice: `bdownloader.exe`, and `bdownloader.com`, the same file marked as a console program, which terminals start first if somebody types `bdownloader`. The [findings](../../../docs/findings/windows.md) say why this and not a second, small program. |
| `VCRUNTIME140.dll`, `VCRUNTIME140_1.dll` | **Not needed.** The app is always linked with the static part of the runtime, by `packaging/windows/build.ps1`. `packaging/windows.sh` refuses a program that needs the DLLs. |
| A file that another program holds | **`bd.store` tries the rename again, for 2 seconds in all**, waiting longer each time, only on Windows and only for "permission denied". Blood gives up after about 75 ms. After that the save fails, the last good copy stays, and the next save tries again. The step that gives a finished download its name needs the same, because virus scanners open new files. Neither may run in the window's own task. |

Then start `windows-trial.yml` again: the packages of phases 3 to 5 were empty in the first run.

## Website
A static page in `site/`, without a build step, on GitHub Pages. It keeps the app's promise: no cookies, no analytics, and nothing loaded from other hosts. Its structure is inspired by product pages such as PyCharm's: a clear opening, then features one by one with a picture of each, then downloads. It uses none of their text, pictures or trademarks.

It says what works now and what is planned. Until there is a release, it offers no download and pictures of the app are marked as design previews.

## macOS signing
Without a Developer ID, macOS blocks the app until the user allows it in the system settings. The release script signs and notarises if credentials are there, and otherwise marks the archive as unsigned. The owner decides.

## Update check
A consent, off by default. It asks GitHub for the newest version once a day and sends nothing but a normal request. GitHub sees the user's IP address, and the consent says so.

## Releasing
`scripts/prepare-release` checks everything and prints the commands. The owner runs them. Nothing publishes by itself.

## Benchmark against JDownloader
The question is whether bDownloader is as fast as JDownloader and how much it needs for that.

| Measured | Cases |
|---|---|
| Time and speed | One 5 GB file, 1,000 files of 100 KB, and a mix. Each with a fast network, a slow one (50 ms delay, 100 Mbit/s), and one that loses 1% of packets |
| Load | Processor time and peak memory during each case, and when idle with 0 and 10,000 links |
| Start | Time until the first download can begin |
| Resume | Bytes downloaded twice after the app is killed half way |

**To keep it fair:** the same machine, server, container limits and number of connections for both, each app's newest release, runs in alternating order, at least 10 runs for each case, and the median with its spread. JDownloader runs without a window, and so does bDownloader, and the window is measured apart. Each app first does one run that does not count, because Java gets faster as it runs. We also report each app with its own first settings, as most people use it.

The report says where JDownloader is better. The numbers hold for Linux in a container, and only for direct links. JDownloader is only run, and its code is not read.

It runs on a GitHub runner, started by hand, because JDownloader's installer needs servers that only offer plain HTTP (owner's decision, 2027-01-01). The logs are public, so they have only the numbers and our own made-up data.

## Test layers
- `website`: Node tests, because these test a page and not Blood code.
`distribution` is tested with container tests that install the archive in an empty system.
