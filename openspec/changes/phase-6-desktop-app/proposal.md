# Desktop app

## Why
This is the part that people see. Someone who knows JDownloader should find their way without a manual.

## What changes
- A native window with downloads, the link grabber, accounts, activity and settings
- Questions for captchas, passwords, file names and consents
- A small command line for scripts
- The complete app, wired together

## Capabilities
### New capabilities
- `desktop-app`: the window and what it shows
- `settings`: choices and their limits
- `command-line`: control from a terminal

## Out of scope
- A web interface and remote control, such as MyJDownloader
- A system tray icon: Blood's `ui` has none
- Themes beyond light and dark, and languages other than English
- Scheduled downloads and automatic reconnect

## Impact
Adds `apps/bdownloader`. Depends on phases 4 and 5.
