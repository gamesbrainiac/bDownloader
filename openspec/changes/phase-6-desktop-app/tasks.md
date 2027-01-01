# Tasks

## 1. Base

- [x] 1.1 [model:opus] [after:3.3] Write `pkg/window` (`bd.window`) without host access: the state, `draw` and `on`, the snapshot that the engine will send, the requests that go back to it, a stand-in engine for tests, and three suites that draw into `ui.FakeShell`; verify: a test adds a link and sees it finish through the stand-in, and the window opens in a container
- [x] 1.2 [model:sonnet] [after:1.1] Write shared parts: rows, progress, state symbols, dialogs and colours for light and dark; verify: tests check names, roles and contrast
- [ ] 1.3 [model:opus] [after:1.1,phase-2-engine#6.2,phase-4-accounts-plugins#6.1,phase-5-extraction-import#4.1] Write `apps/bdownloader`: all real layers in `main`, and the engine behind the window's snapshots; verify: the app downloads one file in the container, and a closed window leaves no process

## 2. Views

- [x] 2.1 [model:sonnet] [after:1.2] Write the downloads view. Cover "Downloads view"; verify: those scenarios pass
- [x] 2.2 [model:sonnet] [after:1.2] Write the link grabber view and add dialog. Cover "Adding links"; verify: those scenarios pass
- [x] 2.3 [model:sonnet] [after:1.2] Write the accounts view with the notice for services; verify: tests add, check and remove an account
- [x] 2.4 [model:sonnet] [after:1.2] Write the settings view. Cover "Settings" and "Private defaults"; verify: those scenarios pass
- [x] 2.5 [model:sonnet] [after:1.2] Write the privacy view. Cover "Privacy view"; verify: those scenarios pass
- [x] 2.6 [model:sonnet] [after:1.2] Write the questions. Cover "Questions"; verify: those scenarios pass
- [x] 2.7 [model:sonnet] [after:1.2] Write the import view; verify: tests go from folder to preview to result

## 3. System

- [ ] 3.1 [model:sonnet] [after:1.3] Use dialogs, notifications and the clipboard on macOS, with replacements on Linux; verify: tests pass with `Host.Memory` and with `Unsupported`
- [ ] 3.2 [model:sonnet] [after:1.3] Write the command line. Cover "Commands" and "Only the same user"; verify: those scenarios pass, and a container test uses two users
- [x] 3.3 [model:opus] [after:phase-1-foundation#2.3] Patch a pinned copy of Blood's `ui` so that the window has a title bar on Wayland desktops that draw none. Cover "Title bar"; verify: those scenarios pass in a container on Weston, and the patch applies cleanly to the official source

## 4. Gate

- [ ] 4.1 [model:sonnet] [after:2.1,2.2,2.3,2.4,2.5,2.6,2.7] Check keyboard use and names in every view. Cover "Keyboard and readability"; verify: those scenarios pass
- [ ] 4.2 [model:opus] [after:1.3,3.1,3.2,3.3,4.1] Run the whole app in the container, replace the stand-in in the privacy test with it, and take pictures of each view; verify: an idle app makes no requests, and `scripts/verify --docker` exits 0 with trace strict for this change
