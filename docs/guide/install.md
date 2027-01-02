# Install

<!-- INSTALLERS: phase 7, tasks 1.2 (Linux) and 1.3 (macOS), fill this block: file names, how to install, how to check
the checksum, how to remove, where the command is on macOS, and what macOS says if the app is not signed. -->
> **There is nothing to install yet.** The names of the installers, and the steps for each system, will be here with the first release.
<!-- END INSTALLERS -->

## What your computer needs

| System | What it needs |
|---|---|
| macOS | A Mac with an Apple chip (M1 or newer) |
| Linux | A 64-bit Intel or AMD computer from about 2009 or later (its processor needs SSE4.2 and POPCNT), or a 64-bit ARM computer. A desktop with Wayland or X11, and a graphics driver for Vulkan; Mesa's software driver is enough. The system needs glibc 2.35 or newer. We tried Ubuntu 22.04 and 24.04, Debian 13 and Fedora 44, on both kinds of processor. Debian 12 should work too. |
| Windows, **experimental** | 64-bit Windows on an Intel or AMD computer from about 2009 or later. We tried it only on Windows Server 2025. |

To unpack RAR and 7z archives you also need [7-Zip](unpacking.md#which-archives).

## What differs between the systems

- **macOS:** accounts cannot be saved yet, because the app is not connected to the Keychain yet.
- **Linux:** you type the names of folders, because the app cannot open a file window there. Messages appear only in the app's window. Screen readers cannot read the window; you can use it with the keyboard alone, or use [the command line](command-line.md).
- **Windows is experimental**, and the name of the window says so. Our main tests cannot run there, so expect problems that the other versions do not have. Plugin files were only tried on a test server with Windows Server 2025, and not on a PC with Windows 10 or 11.

## Updates

bDownloader never installs an update by itself. It looks for a new version only if you allow it, or when you press a button: see [Privacy](privacy.md#looking-for-a-new-version).

Next: [your first download](first-download.md)
