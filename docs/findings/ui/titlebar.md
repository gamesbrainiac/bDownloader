# A title bar on Wayland (P6DA-303)

**It works.** Where the desktop draws no title bar, bDownloader's window has its own: dragging it moves the window, and it has buttons to minimise, maximise and close. Where the desktop draws one, ours is absent. The patch to Blood's `ui` changes 127 lines in 4 files.

Checked on x86-64 in a container with no GPU, with Blood 0.0.30, on Weston 13.0.0, Mutter 46.2 (the compositor of GNOME, here without the rest of GNOME) and labwc 0.7.1.

| Mutter: ours | labwc: the desktop's |
|---|---|
| ![Our bar on Mutter](titlebar/mutter.png) | ![The desktop's bar on labwc](titlebar/labwc.png) |

## The choice
The host reports who draws the bar and passes on requests. The bar itself is Blood code, drawn with `ui`.

- **Small.** A bar drawn by the C host needs its own surfaces, text, icons, hover, themes and scaling, and would have to be redone when the host changes.
- **Testable.** The bar is part of the scene, so its buttons have names, work from the keyboard, and show up in headless tests.
- **The app decides.** Close is the desktop's own close request, so "the app asks first" needs nothing extra.

The move starts when the pointer moves, not at the press. Mutter takes the pointer as soon as a move is asked for, and then a double click never arrives. Instant test clicks hid this; the trial now holds the button as a hand does.

Resizing from the edges is the exception and is in the host: it needs no drawing, and Blood has no diagonal cursors.

## What the patch adds
`ui.WaylandFrame.of(window)` gives `app_draws` and `maximized`. `ui.WaylandFrame.ask(window, act)` takes `.Move`, `.ToggleMaximized`, `.Minimize` or `.Close`. Both take the handle from `Runner.window_handle`. On X11, macOS and Windows they report nothing and do nothing, so our bar never appears there.

| The desktop | `app_draws` |
|---|---|
| has no decoration manager (Mutter and Weston, seen in their list of protocols) | yes |
| has one and answers "client side" | yes |
| has one and answers "server side" (labwc) | no |
| changes its answer | follows, and the window is redrawn |
| shows the window in full screen | no |

It also fixes a fault that the bar made visible: when a desktop restores a maximised window without naming a size, as Weston does, the window stayed as large as the screen.

## How it was checked
| Check | What it covers |
|---|---|
| [Headless tests](titlebar/spike/app_tests.blood) | Both scenarios of "Title bar", button names, keyboard, double click |
| [Scripted compositor](titlebar/frame_probe.c) | All rows of the table above, eight edges and corners, every request, the press a move names |
| [Real pointer](titlebar/drive.sh) on Weston and Mutter | Move by 60,50; resize from a corner and an edge; maximise and restore, also by double click; close asks the app; minimise |
| Picture from labwc | One bar, and it is the desktop's |

Blood's own tests for its Linux host give the same results with and without the patch: 100 pass and the same 18 fail, most of them because this container has no Vulkan driver. In one of two full runs with the patch a 19th failed, about layer-shell panels. We do not know why. Alone it passed 46 of 46 times with the patch.

## Wiring it in
Not done yet, because nothing depends on `ui`.

1. `workspace.blood`: add the member `"third_party/blood-ui/src/**"`. It matches nothing until `apply` has run, which is allowed.
2. `apps/bdownloader`: `Dep { name: "ui", allow_ffi: true }` and the same for `ui.app`, without `source`. `allow_callbacks` is refused for a workspace package and not needed.
3. Run `third_party/blood-ui/apply` as the first step of `scripts/verify`, before any `blood` command, in the macOS workflow and in the release build. In an image without network, copy `src/` in.
4. Move [titlebar.blood](titlebar/spike/titlebar.blood) to the app, and follow [main.blood](titlebar/spike/main.blood) for the loop.

From step 2 on, **every `blood` command in a fresh clone fails until `apply` has run**, with `dependency 'ui' is not a workspace member`. The README and CONTRIBUTING have to say so. The only way around it is to publish the patched source in a repository of ours, and use it as a `.Git` dependency. Blood refuses local repositories for the packages that `ui` itself needs.

Blood's 8 `ui` packages then count as ours for `blood check` (3 seconds the first time) and `blood lint` (advice only). Their tests are left out of `src/`.

## Not checked
- A full GNOME session, KDE, Sway, a real GPU, arm64, touch and high-DPI screens.
- A real desktop that changes its answer while running: only the scripted one did.
- Cursor shapes at the edges. Weston and this Mutter have no `cursor-shape-v1`, so they show the arrow there, as they do for all of Blood's cursors.
- macOS: the patch adds one function there that does nothing, and it has not been compiled.
- The window has no shadow and no right-click menu on the bar. The icons are Blood's fallback characters.
- The two Gherkin scenarios, which need the phase 6 suite. The headless tests have their names, and the steps can use the same calls.

## Run it
```sh
docs/findings/ui/titlebar/trial /tmp/titlebar    # builds, checks and writes pictures
```

Behind a proxy that re-signs TLS, set `BUILD_CA_FILE=<CA bundle>`.
