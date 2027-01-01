# Unpacking and passwords

When all parts of an archive are there, bDownloader unpacks it by itself. The archive stays, unless you turn on **Delete archives after unpacking** in **Settings**, under **Unpacking**. You can turn unpacking off there too.

The files go to the folder of the archive, or to the **Unpack folder** that you set in the same place.

## Which archives

| Archive | What you need |
|---|---|
| `.zip`, `.tar`, `.gz`, `.xz`, `.zst` | Nothing more. Very large ones may need 7-Zip. |
| `.rar`, `.7z`, archives in several parts, and archives with a password | 7-Zip |

**On Linux**, install the package `7zip`, or `p7zip` on some systems, with the program with which you install other software. Some systems leave RAR out of it: then also install the package `7zip-rar`, or take 7-Zip from [7-zip.org](https://www.7-zip.org). If something is missing, a message in the window says what. After you have installed it, start bDownloader again, and it unpacks the archive.

**On a Mac**, you can install 7-Zip with [Homebrew](https://brew.sh): `brew install sevenzip`. We have not tried this on a Mac yet.

bDownloader uses the program `7zz` or `7z`, if it is where your system looks for programs. On a Mac it also looks where Homebrew puts them.

## Passwords

bDownloader first tries the password that you gave with **Add links**, and then your own list. If none fits, it asks you, and other downloads go on.

The list is in **Settings**, under **Passwords**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/settings-passwords-dark.png">
  <img alt="The list of archive passwords, with a field for a new one" src="../findings/ui/views/settings-passwords-light.png" width="720">
</picture>

**The list is saved without encryption.** Use it only for archive passwords, never for passwords of accounts.

## Harmful archives

- An archive that tries to write outside its folder is refused.
- Unpacking stops at 50 GiB or 10,000 files, so that an archive cannot fill your disk. The app then asks. Press **Unpack anyway** if you trust the archive, or **Leave it**. To have larger ones unpacked without a question, raise **Largest unpacked size** or **Most unpacked files** under **Unpacking**.
- If a file of the same name is there already, nothing is unpacked, and the app names the file.
- If an archive is damaged, nothing half-written is left, and the archive stays.

Next: [links from web pages and from a folder](click-n-load.md)
