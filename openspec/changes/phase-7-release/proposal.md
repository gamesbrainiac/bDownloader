# First release

## Why
People need a way to install bDownloader that they can trust, and a page that tells them how to move from JDownloader.

## What changes
- Archives for macOS arm64, Linux x86-64 and Linux arm64, with checksums
- An optional update check
- A user guide, and the list of bundled licences
- A release that the owner starts by hand
- A benchmark against JDownloader, run when everything else is finished

## Capabilities
### New capabilities
- `distribution`: packages, checks and updates

## Out of scope
- App stores, Homebrew, Flatpak and distribution packages
- Installing updates automatically
- Windows

## Impact
Depends on phase 6. Signing for macOS needs the owner's Apple developer account.
