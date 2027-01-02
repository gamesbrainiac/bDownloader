# Design

## Structure
The app is a state, a `draw` function and an `on` function, as Blood's `ui` expects. `draw` reads a snapshot from the engine and never waits. The views, the state and the snapshot are in `pkg/window`, which has no host access and is tested with a stand-in engine. Only `apps/bdownloader` joins them to the real one. The engine runs in its own tasks and sends changes at most 10 times a second, as snapshots through a `Channel`. A task cannot call the window, so `Shell.every` or a pipe wakes it.

Long lists draw only the visible rows.

`pkg/control` (`bd.control`) decides what a request does. It has no host access, so the tests give it a disk in memory, a fake network and a fake plugin. `apps/bdownloader` provides every real layer around it, and nothing else decides there. That package is also the only one that links native code (`ffi`): libcurl, AWS-LC, the window and the engine for plugin files.

One task in `bd.control` holds the state and never waits. What waits for a server, a plugin or the disk is in other tasks, which send it an event when they are done:

| Task | Does |
|---|---|
| runner | the transfers. Before each, `FindFiles` asks the plugins and accounts for the file |
| check, listen | asks servers about links in the grabber; takes links from web pages |
| one quick worker | changes of accounts, plugins and the proxy's password, in the user's order |
| three slow workers | signing in, reading a plugin file or a JDownloader folder, the update check |
| two for captchas | give the user's answers to the plugins |
| unpack | one archive after the other |

Accounts are locked while a service is asked. The window shows a copy, so it never waits for that lock. A service that is still fetching a file is asked again later if another task needs the accounts.

Each part of the window has a mark that says whether it has changed. Only those parts are made and sent, and an app with nothing to do sends none.

The same program runs plugins: with `--plugin-worker` or `--plugin-file-worker` as its first argument it is a worker, before it opens anything. A plugin file then runs without any rights.

On macOS, credentials go to the Keychain through `ui.desktop.CredentialHost`. Several tasks use it, so the patch of `ui` marks it as `shareable`; its C code keeps no state. If the Keychain refuses, the user reads why and the account is not saved. Only `docs/findings/macos/trial app` tries this on a Mac.

**The passphrase** on Linux is derived by `crypto.awslc` (Argon2id, 64 MiB), the only user of cryptography in the app besides TLS. It is the same pinned archive as TLS uses. This is done in a job and never in the window or in the task that holds the state. What the user typed goes to the job through the shared `Board` and not with the job, because jobs are copied; it is wiped when the job has used it. As far as Blood allows: the text field's own history and short texts can stay in memory, as `bd.secrets.wipe` says.

The proxy's password is in the same vault. While it is locked, downloads wait if the proxy has a user name. The vault keeps the password with the host, port and user that it is for, because the settings can change while the old password cannot be deleted. It is never used for another proxy.

The daily check for a newer version, which needs the user's consent, names each version once. The app's data keeps the version that was named, so a restart does not name it again. "Check now" always shows its answer.

When the app crashes, Blood's runtime writes the place to standard error, which goes nowhere on a desktop, and it has no hook for anything else. So the app starts itself once more as the crash watch, with `--crash-watch`, which reads the app's standard error and passes it on. If that ends with a crash, the watch writes `crash-new.txt` in the app's data folder (mode 600, at most 64 KiB): the version, the system, the kind of crash, the place in the program and the functions on the way there. It copies only what it knows, so nothing that a library prints gets in, such as a link or a path. The next start renames it to `crash.txt` and tells the user. After a kill there is none. The watch costs one process of about 2 MB. For it, `bd.app` calls `dup2`. On Windows the watch gets the standard error through a pipe, which `bd.windows.heard_by` sets up.

"Delete all app data" ends every task first, then deletes, and then only waits for the window to close. So nothing can be saved again.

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
