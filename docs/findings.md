# Findings

What the spikes found about Blood 0.0.30 and the platforms. All but the Windows part was checked on Linux x86-64
only; macOS and Linux arm64 were not tried. Each page says how to run it again and what else it did not check.

## TLS fallback ([full](findings/tls.md))
- Blood's client speaks TLS 1.3 only. A server without it shows up as a handshake alert 70 or a
  version downgrade, both certain, or as alert 40, which is unclear. Compare the error's `detail`;
  the error kind alone also covers other failures.
- All three come before any certificate, so curl cannot be used to hide a certificate that Blood
  refused. curl must do its own certificate checks, and `bd.curl` needs tests for them.
- The owner chose to try curl on alert 40 too
  ([phase 2 design](../openspec/changes/phase-2-engine/design.md)).
- Downloads need `total_ms: 0`: Blood's client otherwise limits a whole request to 60 s.

## libcurl through FFI ([full](findings/curl.md))
- A ranged, streamed GET over TLS 1.2 with cancellation works with six C functions and no callbacks
  into Blood. Drive `curl_multi` from Blood; a blocking handle occupies a pool thread.
- The loop must check for cancellation itself, and set the proxy even when there is none.
- For release, `packaging/libcurl/build` makes a static libcurl 8.24.0 against the AWS-LC that
  `tls.awslc` uses. Tried on Linux x86-64 only.

## Native UI on Linux ([full](findings/ui.md))
- `ui` runs in headless tests and in real windows under X11 and Wayland, with a software Vulkan driver.
- A user needs a display, a Vulkan driver and some system libraries, even for the command line.
- No screen reader support, and on Linux no file dialogs or notifications.
- Blood 0.0.30 drops the key for menus. `third_party/blood-ui/menukey.patch` passes it on, checked in X11; for Windows
  only written, not run. A Mac has no such key. Shift+F10 does the same. `ui` has no menu for a window, so ours is drawn.
- Blood draws no title bar, so some Wayland desktops give the window none. The owner decided that
  bDownloader draws its own ([phase 6 design](../openspec/changes/phase-6-desktop-app/design.md)).

## Plugin isolation ([full](findings/plugins.md))
- `caps: []` stops a plugin's normal code from reaching the machine, but a package can widen its own
  access with `test_caps` or by leaving `caps` out, and `blood test` then runs it. So the manifest
  check runs before anything that builds or runs Blood code.
- Nothing inside one process stops an endless loop or survives a trap. Plugins run in a worker process.

## Plugins as WebAssembly files ([full](findings/wasm.md))
- A `bd.plugin` plugin builds to one file without imports. WAMR's classic interpreter runs it from Blood, and
  stops loops, memory use and bad files. A page of 100 KB takes 15 ms. Tried on Linux x86-64 and macOS arm64.
- Plugin files must be built without SIMD. WAMR's memory limit does not cover what a module declares, so check that.
- A package from Git may not hold functions that need access, or an author's `blood check` refuses it.
  So `bd.plugin` and `bd.consent` have none; `bd.worker` and `bd.store` do.
- Before the worker opens a plugin file, it gives up its rights: on Linux it can then only compute and answer. On macOS it can
  also make memory run that it wrote before. What was open stays open there, so the worker gets only its pipes. On Windows the app starts a program of its own for them, in a container without any rights ([windows-plugins.md](findings/windows-plugins.md)). That was tried on a GitHub runner with Windows Server 2025, and not on Windows 10 or 11.

## Windows ([full](findings/windows.md))
- Seen in runs on a GitHub runner: windows, TLS 1.3, files, locks and worker processes work, and so do the
  unit tests of every package that had code, except `bd.curl`.
- Needs code of its own: credentials, the command line's pipe, and the libcurl shim, whose sockets Blood
  cannot wait for there. Programs need `VCRUNTIME140.dll`, unless they are linked as `packaging/windows/build.ps1` does, and a file that another program holds cannot be saved.

## Blood itself
- `blood fmt` is not implemented, so the format check covers whitespace only.
