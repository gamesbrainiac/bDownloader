# Native UI on Linux (spike 2.3, P1F-203)

**Yes, Blood's `ui` works for us on Linux.** The same window runs in headless tests and as a real window, under X11 and Wayland, without a GPU. Nothing in the phase 6 design is impossible. One problem needs a decision: **on Wayland desktops that leave the title bar to the app, such as GNOME, the window has no title bar**.

Checked on x86-64 with Blood 0.0.30, Ubuntu 24.04, Clang 19.1.1, wgpu-native 29.0.1.1 and Mesa 25.2.8 (lavapipe).

![The spike after a paste and a scroll](ui/window.png)

## What works
| Question | Answer |
|---|---|
| 10,000 rows | `v.list` draws only the rows we give it. The scene stays under 80 nodes, also at row 9,999. |
| Headless tests | `ui.FakeShell` and a `Tape`, with no window, GPU, fonts or development packages |
| Names, roles and text | `w.a11y.speak(id)` gives `Add, button`, `Link, text field, https://…` or `list item, 1 of 10000`. `pack_full` lists every node, so a step can find a control by its words. |
| Paste | Text works on X11 and Wayland, into a field. On X11 it also works with no field in focus (`ui.engine.host_clipboard_read`). Copy works on X11. |
| Updates from background tasks | Yes, but a task cannot call the window: the compiler refuses it. Send a snapshot through a `Channel`, then wake the window through a pipe that `Shell.fd` watches. |

`Shell.every` is a timer that can replace the pipe. The pipe needs `ffi: Ffi {}` in the app's manifest, and the timer does not.

## What a user's Linux machine needs
- A Wayland or X11 session, and a **Vulkan driver** with `libvulkan.so.1`. Mesa's software driver is enough.
- `libwayland-client`, `libxcb`, `libxcb-randr`, `libxkbcommon`, `libfreetype`, `libharfbuzz`, `libfontconfig`, `libgcc_s`, and at least one font. The program does not start without these libraries, even for the command line.

Without a display or a Vulkan driver, no window opens, the reason goes to standard error, and the spike exits with 2.

**wgpu-native can be shipped both ways**, and both builds opened the window:

| | Program | Extra file |
|---|---|---|
| Linked in (recommended) | 9.0 MB | none |
| Beside the program, in `lib/` | 1.8 MB | `libwgpu_native.so`, 9.3 MB |

The linker takes the static library when `libwgpu_native.so` is not in the library folder. For the shared one, `spike/clang-origin` adds the search path.

## What a build needs
- Clang 19. Our image has Clang 18, and the README asks for 19 or newer.
- The `-dev` packages in the [Dockerfile](ui/Dockerfile), and wgpu-native v29 in `/usr/local`. The README says that without them the build still succeeds and the program cannot open a window. So a release build has to prove that it can open one.
- We found no published checksum for wgpu-native, and the proxy blocked its release page. The Dockerfile pins the SHA-256 of the files we downloaded, for both architectures.

## Limits found
- **No title bar on some Wayland desktops.** `ui` asks the desktop to draw one and draws none itself. Weston draws none. As far as we know GNOME does the same, but we did not test it. `ui` has no call to let us move the window from our own bar.
- **No screen reader support**, as the design says. Tests can read names and roles, but Linux does not pass them on.
- **`ui.kit.progress_bar` reads as `grid`**, and `describe_range` does not change that. `describe_image` or `describe_label` gives it a name.
- `ui.desktop` has only stubs on Linux for file dialogs, notifications, and files and pictures on the clipboard.
- The spike used 184 MB of memory with the software driver.

## For phase 6
1. **Title bar, for the owner to decide.** We recommend X11 when both are available, which GNOME shows with a title bar. `ui` tries Wayland first, so our start menu entry would have to clear `WAYLAND_DISPLAY`. The alternative is to accept a window without one.
2. Keep the command line usable on servers: a separate small program avoids the desktop libraries.
3. Clipboard watching on Wayland: desktops normally show the clipboard only to the focused window, so expect it to work only then. Not tested.

## Long lists
Measured on 1 January 2027 in a release build, on a cloud machine with 4 cores. Of the downloads, 10 run, and they are in packages of 100. The links are in one package.

| | Before | After |
|---|---|---|
| A snapshot of 10,000 downloads, in the window | 1.7 to 2.7 ms | 0.3 to 0.8 ms |
| The same with 100,000 | 31 to 35 ms | 7.5 to 11.4 ms |
| 100,000 links in the grabber, if something is new | 104 ms | 15 to 19 ms |
| The same, if nothing is new | 104 ms | below 0.01 ms |
| The test that opens 100,000 links, in a debug build | 9.9 s | 4.1 s |

- Words, such as sizes and shortened names, are made for the rows that are drawn. Making them for every row took most of the time.
- The window takes over the engine's rows without a copy. It looks at each once, to see whether it has moved or failed, and frees the old ones.
- **The engine copies all rows for each snapshot**, which comes on top: 0.4 to 1.7 ms for 10,000 downloads, and 7 to 18 ms for 100,000. Comparing them for notifications takes 0.1 and up to 2.8 ms. With 10,000 downloads, all of it stays below 3 ms.
- While links are being checked, each result is news, so the grabber's part is made again for each snapshot.
- Tests limit the steps that a snapshot may take (`@budget`), so they do not depend on the machine. Time to draw was not measured.

## Not checked
Linux arm64, macOS, a real GPU, GNOME and KDE, high-DPI screens, input methods, resizing and long runs.

## Run it
From `docs/findings/ui`:

```sh
docker build -t bd-spike-ui .          # also runs the headless tests
mkdir -p /tmp/ui && chmod 777 /tmp/ui
docker run --rm --network none -v /tmp/ui:/out bd-spike-ui drive /out static    # or: shared
docker run --rm --network none -v /tmp/ui:/out bd-spike-ui wayland /out
(cd spike && blood test)               # the headless tests alone, without Docker
```

Behind a proxy that re-signs TLS, add `--network host --build-arg HTTPS_PROXY --build-arg APT_HTTPS=1 --secret id=ca,src=<CA bundle>` to the build.
