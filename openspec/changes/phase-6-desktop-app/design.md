# Design

## Structure
The app is a state, a `draw` function and an `on` function, as Blood's `ui` expects. `draw` reads a snapshot from the engine and never waits. The engine runs in its own tasks and sends changes at most 10 times a second.

Long lists draw only the visible rows.

## Limits of the platform
From Blood's documentation and phase 1 spike 2.3:
| Linux has no | What we do |
|---|---|
| File dialogs | A text field for the folder, with checks and suggestions |
| Notifications | Messages in the window |
| Screen reader support | Full keyboard use, and the command line. We say so in the documentation |

macOS uses the system's dialogs, notifications and screen reader support.

## Command line
The same program. With a command, it talks to the running app through a socket that only the user can open. Without a running app, it starts one for `add`, and says so for the others.

## Look
Close to JDownloader where habits matter: tabs for downloads and link grabber, packages that open to show files, and a speed display at the bottom.

## Test layers
- `desktop-app`, `settings`: acceptance with `ui.FakeShell`, which needs no window. Pictures of the main views from the container are checked by a person.
- `command-line`: acceptance, plus a container test with a running app.
