# Design

## Structure
The app is a state, a `draw` function and an `on` function, as Blood's `ui` expects. `draw` reads a snapshot from the engine and never waits. The views, the state and the snapshot are in `pkg/window`, which has no host access and is tested with a stand-in engine. Only `apps/bdownloader` joins them to the real one. The engine runs in its own tasks and sends changes at most 10 times a second, as snapshots through a `Channel`. A task cannot call the window, so `Shell.every` or a pipe wakes it.

Long lists draw only the visible rows.

## Limits of the platform
From Blood's documentation and phase 1 spike 2.3:
| Linux has no | What we do |
|---|---|
| File dialogs | A text field for the folder, with checks and suggestions |
| Notifications | Messages in the window |
| Screen reader support | Full keyboard use, and the command line. We say so in the documentation |

A Linux user needs a Vulkan driver (Mesa's software driver is enough) and the desktop libraries listed in `docs/findings/ui.md`. Without a display or a driver, the app says why on standard error and exits 2. Release builds need Clang 19 and wgpu-native v29, linked in. Without them the build succeeds but cannot open a window, so the release check opens one.

macOS uses the system's dialogs, notifications and screen reader support.

## Title bar on Wayland
Blood asks the desktop for a title bar and draws none itself. Weston draws none, and GNOME probably does the same. The owner decided that bDownloader has its own.

Blood takes issues but no outside pull requests, so we keep a patched copy of its `ui` package, pinned to the toolchain's version. The change is kept as a small patch file with a script that applies it to the official source, so an update shows at once whether it still fits. The bar appears only when the desktop does not draw one. We drop our copy when Blood has this.

## Command line
The same program. With a command, it talks to the running app through a socket that only the user can open. Without a running app, it starts one for `add`, and says so for the others.

## Look
Close to JDownloader where habits matter: tabs for downloads and link grabber, packages that open to show files, and a speed display at the bottom.

## Test layers
- `desktop-app`, `settings`: acceptance with `ui.FakeShell`, which needs no window. Pictures of the main views from the container are checked by a person.
- `command-line`: acceptance, plus a container test with a running app.

## The patched `ui`
`third_party/blood-ui/src` is committed when the app first depends on it (task 1.1), with Blood's licences, so that a
fresh clone builds without a network step. `third_party/blood-ui/apply` makes it from the official release and the
patch. A check in pre-push makes it again and compares: nobody edits `src/` by hand. Our format and lint checks leave
it out, because it is not our code. The patch goes when Blood draws its own title bar (anomalyco/blood#13425).
See [the findings](../../../docs/findings/ui/titlebar.md).
