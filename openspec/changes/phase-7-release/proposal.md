# First release

## Why
People need a way to install bDownloader that they can trust, and a page that tells them how to move from JDownloader.

## What changes
- Installers with checksums: a `.dmg` for macOS arm64, and `.deb`, `.rpm`, AppImage and a plain archive for Linux x86-64 and arm64
- An experimental installer for Windows x86-64, which our BDD tests cannot cover
- A website on GitHub Pages that shows what the app does
- An optional update check
- A user guide, and the list of bundled licences
- A release that the owner starts by hand
- A benchmark against JDownloader, run when everything else is finished

## Capabilities
### New capabilities
- `distribution`: packages, checks and updates
- `website`: the landing page

## Out of scope
- App stores, Homebrew, Flatpak and package repositories
- Installing updates automatically
- Windows on ARM

## Impact
Depends on phase 6. Signing for macOS needs the owner's Apple developer account.
