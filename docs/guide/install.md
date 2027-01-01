# Install

<!-- INSTALLERS: phase 7, tasks 1.2 (Linux) and 1.3 (macOS), fill this block: file names, how to install, how to check
the checksum, how to remove, where the command is on macOS, and what macOS says if the app is not signed. -->
> **There is nothing to install yet.** The names of the installers, and the steps for each system, will be here with the first release.
<!-- END INSTALLERS -->

## What your computer needs

| System | What it needs |
|---|---|
| macOS | A Mac with an Apple chip (M1 or newer) |
| Linux | A 64-bit Intel, AMD or ARM computer with a desktop (Wayland or X11), and a graphics driver for Vulkan. Mesa's software driver is enough. The system needs glibc 2.35 or newer, as Ubuntu 22.04, Debian 12 and current Fedora have. |
| Windows, **experimental** | 64-bit Windows on Intel or AMD |

To unpack RAR and 7z archives you also need [7-Zip](unpacking.md#which-archives).

## What differs between the systems

- **macOS:** nobody has tried bDownloader on a Mac yet.
- **Linux:** you type the names of folders, because the app cannot open a file window there. Messages appear only in the app's window. Screen readers cannot read the window; you can use it with the keyboard alone, or use [the command line](command-line.md).
- **Windows:** the app has not been put together for Windows yet. When it is, it will be **experimental**, and the name of the window will say so: our main tests cannot run there, so expect problems that the other versions do not have. Plugin files will not work there at first.

## Updates

bDownloader never installs an update by itself. It looks for a new version only if you allow it, or when you press a button: see [Privacy](privacy.md#looking-for-a-new-version).

Next: [your first download](first-download.md)
