# Tasks

## 1. Base

- [x] 1.1 [model:sonnet] [after:phase-1-foundation#1.1] Define links, packages, download states and their allowed changes in `pkg/model`; verify: unit tests cover each allowed change and refuse the others
- [x] 1.2 [model:haiku] [after:phase-1-foundation#1.1] Scaffold `pkg/engine`, `pkg/net`, `pkg/curl`, `pkg/store` and `apps/fakehost` with their `caps`, and the suites `transfers`, `queue` and `saved-state` with an empty World each; verify: `scripts/verify` exits 0
- [x] 1.3 [model:sonnet] [after:1.2] Build the fake host: deterministic files, ranges, validators, and each fault from the design, with TLS 1.3, 1.2 and 1.1 ports and a compose file; verify: a curl script gets the expected answer for each fault
- [x] 1.4 [model:opus] [after:1.1,1.2] Define the `Transfer` service, its errors, and a scripted fake layer for tests, including the request reason from `bd.consent`; verify: a test streams, cancels and fails through the fake

## 2. One download

- [x] 2.1 [model:opus] [after:1.4] Write the download state machine for one connection. Cover "Correct files"; verify: those scenarios pass
- [x] 2.2 [model:opus] [after:2.1] Plan segments and split them while running. Cover "Several connections"; verify: those scenarios pass, and a property test shows that segments never overlap or leave a gap
- [x] 2.3 [model:sonnet] [after:2.2] Add resume and validators. Cover "Resume"; verify: those scenarios pass
- [x] 2.4 [model:sonnet] [after:2.3] Add retries and waits. Cover "Retries"; verify: those scenarios pass with a fixed clock
- [x] 2.5 [model:sonnet] [after:1.1] Choose file names in their own module. Cover "Safe names and places"; verify: those scenarios pass, and a property test shows that no name leaves the folder
- [x] 2.6 [model:haiku] [after:2.1] Check checksums (SHA-1, SHA-256) as a stream, and say so when one is MD5, which Blood cannot stream. Cover "Checksums"; verify: those scenarios pass

## 3. Backends

- [x] 3.1 [model:opus] [after:1.3,1.4] Write the native layer over `http.Client.Reactor` and `tls.awslc`; verify: container tests download from the TLS 1.3 port with 4 connections
- [x] 3.2 [model:opus] [after:1.3,1.4] Write `bd.curl` and its layer, from the phase 1 spike; verify: container tests pass for TLS 1.2, HTTP proxy and SOCKS5, under AddressSanitizer
- [x] 3.3 [model:opus] [after:3.1,3.2] Route between the backends. Cover "Backend choice"; verify: those scenarios pass, and a container test confirms each against real servers

## 4. Queue

- [x] 4.1 [model:sonnet] [after:1.1,1.2] Choose what runs next. Cover "Limits" and "Order"; verify: those scenarios pass
- [x] 4.2 [model:sonnet] [after:4.1] Add control of downloads, packages and the queue. Cover "Control"; verify: those scenarios pass
- [x] 4.3 [model:sonnet] [after:1.4] Write the shared speed limiter. Cover "Speed limit"; verify: those scenarios pass with a fixed clock
- [ ] 4.4 [model:opus] [after:4.2,6.1] Remove downloads, packages and finished ones, through the queue, the runner and the saved state. Cover "Removal"; verify: those scenarios pass, and the headless container test removes a running download and finds no `.part` file after a restart

## 5. State

- [x] 5.1 [model:sonnet] [after:1.1,1.2] Write versioned files with a previous copy. Cover "State survives a restart" and "Damaged state"; verify: those scenarios pass
- [x] 5.2 [model:sonnet] [after:5.1] Add the lock and hand-over to a running app. Cover "One app at a time"; verify: those scenarios pass
- [x] 5.3 [model:sonnet] [after:5.1] Define the settings in `bd.model` with first values and allowed ranges, and save them in `bd.store`. Cover "Settings after a restart"; verify: that scenario passes, and a unit test shows that clipboard watching, the watch folder and every consent are off at first

## 6. Gate

- [x] 6.1 [model:opus] [after:2.4,2.5,2.6,3.3,4.2,4.3,5.1,5.3] Run engine, queue, backends and state together in a headless program for tests; verify: in the container, 50 downloads survive 20 random kills and every file is identical
- [ ] 6.2 [model:sonnet] [after:4.4,5.2,6.1,phase-1-foundation#5.1] Close the phase; verify: `scripts/verify --docker` exits 0 with trace strict for this change
