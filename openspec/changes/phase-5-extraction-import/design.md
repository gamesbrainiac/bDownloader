# Design

## Extraction
| Format | How |
|---|---|
| zip, tar, gz, xz, zst | Blood packages |
| rar, 7z and their parts | `7zz` or `7z`, if installed |

We do not ship 7-Zip. If it is missing, the package says so and everything else works.

Archives are not trusted. Files go to a new folder first and are moved when all is well. Paths that leave the folder and links that point out of it are refused. There is a limit on total size and on the number of files. Passwords go to 7-Zip through standard input, because other users can see command lines.

## Import
JDownloader keeps settings as JSON in `cfg/`, and lists as numbered zip files with JSON inside. Task 1.2 confirms this with files from a real installation made for the purpose. It is made on a GitHub runner with made-up links, and only the format is written to the public log. Only fields listed in `docs/protocols/jdownloader-files.md` are used, and the rest are reported.

Import reads, shows what it would do, and changes nothing until the user agrees.

## Test layers
Acceptance for both, plus container tests with real 7-Zip and harmful archives.
