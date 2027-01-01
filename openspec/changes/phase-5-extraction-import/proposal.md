# Extraction and JDownloader import

## Why
Large downloads usually arrive as archives in parts, and JDownloader unpacks them without being asked. People who switch also have years of settings and a list of unfinished downloads that they want to keep.

## What changes
- Unpack archives after all their parts are there, with a list of passwords
- Import settings, download lists and link lists from a JDownloader folder

## Capabilities
### New capabilities
- `extraction`: unpacking finished archives
- `jdownloader-import`: moving from JDownloader

## Out of scope
- Our own RAR or 7z code. Blood has none, so the user's 7-Zip is used.
- Creating or repairing archives
- Importing accounts and passwords. The user adds them again.
- Changing anything in the JDownloader folder

## Impact
Adds `bd.extract` and `bd.importer`. Depends on phases 2 and 3.
