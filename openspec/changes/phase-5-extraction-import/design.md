# Design

## Extraction
| Format | How |
|---|---|
| zip, tar, gz, xz, zst | Blood packages |
| rar, 7z and their parts | `7zz` or `7z`, if installed |

We do not ship 7-Zip. If it is missing, the package says so and everything else works.

Archives are not trusted. Files go to a new folder first and are moved when all is well. Paths that leave the folder and links that point out of it are refused. There is a limit on total size and on the number of files. Passwords go to 7-Zip through standard input, because other users can see command lines.

**After a kill** the next start finishes the move, or begins again if no file had moved. Every file is there once and whole.

**After a power cut** the same holds, because an archive can be deleted after unpacking and would be the only other copy. In this order: every unpacked file and its folder is flushed, the saved list says that they move, they move, their new folders are flushed, the archive is deleted if the user wants that, and the saved list says that it is unpacked. Files are flushed several at a time: 3000 small ones took 0.34 s in place of 0.16 s, and one of 2 GB no measurable time more (Linux, ext4, a busy machine). This relies on a drive that keeps what it says it has kept. Some file systems cannot flush folders, and there nothing more can be done.

**An archive that failed** because it is damaged or lacks a password stays so, with its words, also after a restart. It is tried again when the user asks, after a new password (if that was missing), or when a part was downloaded again. Other failures, and a kill, are tried again at the next start.

## Import
JDownloader keeps settings as JSON in `cfg/`, and lists as numbered zip files with JSON inside. Task 1.2 confirms this with files from a real installation made for the purpose. It is made on a GitHub runner with made-up links, and only the format is written to the public log. Only fields listed in `docs/protocols/jdownloader-files.md` are used, and the rest are reported.

Import reads, shows what it would do, and changes nothing until the user agrees.

## Test layers
Acceptance for both, plus container tests with real 7-Zip and harmful archives.
