# Tasks

## 1. Base

- [x] 1.1 [model:opus] [after:3.3] Write `pkg/window` (`bd.window`) without host access: the state, `draw` and `on`, the snapshot that the engine will send, the requests that go back to it, a stand-in engine for tests, and three suites that draw into `ui.FakeShell`; verify: a test adds a link and sees it finish through the stand-in, and the window opens in a container
- [x] 1.2 [model:sonnet] [after:1.1] Write shared parts: rows, progress, state symbols, dialogs and colours for light and dark; verify: tests check names, roles and contrast
- [x] 1.3 [model:opus] [after:1.1,phase-2-engine#6.2,phase-4-accounts-plugins#6.1,phase-5-extraction-import#4.1] Write `apps/bdownloader`: all real layers in `main`, and the engine behind the window's snapshots; verify: the app downloads one file in the container, and a closed window leaves no process

## 2. Views

- [x] 2.1 [model:sonnet] [after:1.2] Write the downloads view. Cover "Downloads view"; verify: those scenarios pass
- [x] 2.2 [model:sonnet] [after:1.2] Write the link grabber view and add dialog. Cover "Adding links"; verify: those scenarios pass
- [x] 2.3 [model:sonnet] [after:1.2] Write the accounts view with the notice for services; verify: tests add, check and remove an account
- [x] 2.4 [model:sonnet] [after:1.2] Write the settings view. Cover "Settings" and "Private defaults"; verify: those scenarios pass
- [x] 2.5 [model:sonnet] [after:1.2] Write the privacy view. Cover "Privacy view"; verify: those scenarios pass
- [x] 2.6 [model:sonnet] [after:1.2] Write the questions. Cover "Questions"; verify: those scenarios pass
- [x] 2.7 [model:sonnet] [after:1.2] Write the import view; verify: tests go from folder to preview to result
- [x] 2.8 [model:sonnet] [after:2.1,phase-2-engine#4.4] Add the missing actions to the downloads view: remove, clear finished, open the folder, enable and disable, and a question before unfinished data is thrown away. Cover the rest of "Downloads view"; verify: those scenarios pass
- [x] 2.9 [model:sonnet] [after:2.5] Add "delete all app data" to the privacy view, with a question first; verify: its scenarios pass, and downloaded files stay

## 3. System

- [x] 3.1 [model:sonnet] [after:1.3] Use dialogs, notifications and the clipboard on macOS, with replacements on Linux; verify: tests pass with `Host.Memory` and with `Unsupported`
- [x] 3.2 [model:sonnet] [after:1.3] Write the command line. Cover "Commands" and "Only the same user"; verify: those scenarios pass, and a container test uses two users
- [x] 3.3 [model:opus] [after:phase-1-foundation#2.3] Patch a pinned copy of Blood's `ui` so that the window has a title bar on Wayland desktops that draw none. Cover "Title bar"; verify: those scenarios pass in a container on Weston, and the patch applies cleanly to the official source

## 4. Gate

- [x] 4.1 [model:sonnet] [after:2.1,2.2,2.3,2.4,2.5,2.6,2.7,2.8,2.9] Check keyboard use and names in every view. Cover "Keyboard and readability"; verify: those scenarios pass
- [x] 4.2 [model:opus] [after:1.3,3.1,3.2,3.3,4.1] Run the whole app in the container, replace the stand-in in the privacy test with it, and take pictures of each view; verify: an idle app makes no requests, and `scripts/verify --docker` exits 0 with trace strict for this change

## 5. What somebody from JDownloader misses
- [x] 5.1 [model:opus] [after:4.2] Close a package with its arrow, say where started links went, let Delete work in every list, show row actions only for a pick, and fit small windows; verify: scenarios and unit tests pass, and `docker/window/run` exits 0
- [x] 5.2 [model:opus] [after:5.1] Pick several rows with mouse and keyboard, act on all of them, and offer the actions in a menu on right-click; verify: scenarios and unit tests pass with 10,000 rows, and `docker/app/run` exits 0
- [x] 5.3 [model:opus] [after:5.2] Add links in a field of several lines, open the speed limit with a click on the speed, and move the theme into the settings; verify: scenarios and unit tests pass, and `docker/app/run` exits 0
- [x] 5.4 [model:sonnet] [after:5.1] Keep only the newest 5,000 requests in the activity list, and say so in the Privacy view when older ones were left out; verify: a scenario, and the list's memory stays the same after 100,000 requests
