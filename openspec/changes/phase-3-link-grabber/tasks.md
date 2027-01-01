# Tasks

## 1. Base

- [ ] 1.1 [model:haiku] [after:phase-1-foundation#5.1] Scaffold `pkg/grabber` and the suites `link-grabber`, `click-n-load` and `watch-folder`, each with an empty World; verify: `scripts/verify` exits 0
- [x] 1.2 [model:sonnet] [after:-] Describe Click'n'Load and `.crawljob` in `docs/protocols/`, from public descriptions only, with a source for each claim. Note what could not be confirmed; verify: every scenario of both specs is backed by a source or marked for the owner

## 2. Grabber

- [ ] 2.1 [model:sonnet] [after:1.1] Find, clean up and compare links. Cover "Finding links"; verify: those scenarios pass, and a property test finds links in random text
- [ ] 2.2 [model:sonnet] [after:2.1] Group links into packages. Cover "Packages"; verify: those scenarios pass
- [ ] 2.3 [model:sonnet] [after:2.1] Check links online. Cover "Online check"; verify: those scenarios pass
- [ ] 2.4 [model:sonnet] [after:2.2,2.3] Move packages to the queue. Cover "Starting downloads"; verify: those scenarios pass
- [ ] 2.5 [model:sonnet] [after:2.1] Add clipboard watching behind its setting. Cover "Clipboard watching"; verify: those scenarios pass

## 3. Click'n'Load

- [ ] 3.1 [model:sonnet] [after:1.1,1.2] Read requests: forms, the key literal and decryption. Cover "Compatible with existing pages" and "Refused input"; verify: those scenarios pass
- [ ] 3.2 [model:opus] [after:3.1] Serve port 9666 with its limits and host check. Cover "Local only"; verify: those scenarios pass, and a container test posts from a page in Chromium

## 4. Watch folder

- [ ] 4.1 [model:sonnet] [after:1.1,1.2] Read both `.crawljob` forms. Cover "Problems with jobs"; verify: those scenarios pass
- [ ] 4.2 [model:sonnet] [after:4.1] Watch the folder. Cover "Reading jobs"; verify: those scenarios pass, and a container test uses a real folder

## 5. Gate

- [ ] 5.1 [model:sonnet] [after:2.4,2.5,3.2,4.2,phase-2-engine#6.2] Connect all three to the engine in the headless test program; verify: `scripts/verify --docker` exits 0 with trace strict for this change
