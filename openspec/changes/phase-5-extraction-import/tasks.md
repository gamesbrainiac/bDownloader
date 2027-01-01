# Tasks

## 1. Base

- [x] 1.1 [model:haiku] [after:phase-1-foundation#5.1] Scaffold `pkg/extract`, `pkg/importer` and the suites `extraction` and `jdownloader-import`, each with an empty World; verify: `scripts/verify` exits 0
- [ ] 1.2 [model:sonnet] [after:phase-1-foundation#5.1] Describe JDownloader's settings and list files in `docs/protocols/jdownloader-files.md`, from files of a real installation made for the purpose, and not from its source. Add small made-up fixtures; verify: each field has a fixture, and nothing personal is in them

## 2. Extraction

- [x] 2.1 [model:sonnet] [after:1.1] Unpack zip and tar formats through a staging folder. Cover "Harmful archives"; verify: those scenarios pass, and container tests pass with harmful samples
- [x] 2.2 [model:sonnet] [after:2.1] Run 7-Zip and read its results. Cover "Passwords"; verify: those scenarios pass, and container tests pass with real 7-Zip
- [ ] 2.3 [model:sonnet] [after:2.2] Start unpacking when packages are complete. Cover "Automatic unpacking"; verify: those scenarios pass

## 3. Import

- [ ] 3.1 [model:sonnet] [after:1.1,1.2] Find and read a JDownloader folder. Cover "Finding and reading"; verify: those scenarios pass
- [ ] 3.2 [model:sonnet] [after:3.1] Turn its data into ours. Cover "What is imported"; verify: those scenarios pass
- [ ] 3.3 [model:sonnet] [after:3.2] Add the preview and the import itself. Cover "The user decides"; verify: those scenarios pass

## 4. Gate

- [ ] 4.1 [model:sonnet] [after:2.3,3.3,phase-3-link-grabber#5.1] Close the phase; verify: `scripts/verify --docker` exits 0 with trace strict for this change
