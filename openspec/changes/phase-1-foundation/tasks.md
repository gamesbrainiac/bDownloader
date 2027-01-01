# Tasks

## 1. Workspace and image

- [x] 1.1 [model:haiku] [after:-] Create the Blood workspace: `workspace.blood` pinned to 0.0.30, the root `acceptance` package, and `pkg/model`, `pkg/consent` and `pkg/plugin` with explicit `caps`. Add LICENSE (MIT), README, .gitignore and .editorconfig; verify: `blood check` exits 0
- [x] 1.2 [model:sonnet] [after:-] Write `docker/Dockerfile`: base image by digest, and Blood 0.0.30, `haemo` built from commit 05fc30424655710681977557dff42ea7bdf1719a, Node 22, OpenSpec 2.5.0, Boardy 1.0.1 and gitleaks, each with a version and checksum. Add `scripts/docker-build`; verify: the image builds and prints every tool's version
- [x] 1.3 [model:sonnet] [after:1.1,1.2] Write `scripts/verify` with `--docker`. Cover "One verify command" and "Verify in Docker" in `tools/tests/verify.test.mjs`; verify: those tests pass and `scripts/verify --docker` exits 0

## 2. Spikes

- [x] 2.1 [model:opus] [after:1.1] Spike TLS fallback: connect `http.Client.Reactor` with `tls.awslc` to a local TLS 1.2-only server and find the exact error that means "no TLS 1.3". Record it in `docs/findings/tls.md`; verify: a runnable snippet tells TLS 1.2-only, expired certificate and refused connection apart
- [x] 2.2 [model:opus] [after:1.1] Spike libcurl through FFI: a ranged, streamed GET over TLS 1.2, cancelled half way, with the smallest possible C shim. Record it in `docs/findings/curl.md`; verify: the snippet passes under AddressSanitizer
- [x] 2.3 [model:opus] [after:1.1] Spike the native UI in Docker: what Linux needs, whether a window opens under a virtual display with a software Vulkan driver, and how headless tests work. Record it in `docs/findings/ui.md`; verify: a screenshot and a headless test from the container
- [x] 2.4 [model:sonnet] [after:1.1] Spike plugin isolation: show that a `caps: []` package cannot reach files, network, processes or the clock, including through a service its caller provides. Record it in `docs/findings/plugins.md`; verify: each attempt has the compiler's refusal

## 3. Checks

- [x] 3.1 [model:sonnet] [after:-] Write `tools/trace.mjs` and its tests. Cover "Traceability"; verify: `node --test tools/tests/trace.test.mjs` passes
- [x] 3.2 [model:sonnet] [after:-] Write the part of `tools/conformance` that reads haemo's generated files and step sources into pairs, with helpers and stable keys, and its tests against the `examples/cart` fixture from Haemoglobin; verify: each pair has the right step, function, source and place
- [x] 3.3 [model:sonnet] [after:3.2] Write the Jev client, the report and the command. Cover every `step-conformance` scenario against a local fake API; verify: `node --test tools/tests/conformance.test.mjs` passes without network access
- [x] 3.4 [model:haiku] [after:-] Write `tools/access.mjs`, which compares each package's `caps` with `tools/access.json`. Cover "Limited package access"; verify: `node --test tools/tests/access.test.mjs` passes
- [x] 3.5 [model:sonnet] [after:-] Write the hooks in `.githooks` and the secret rules, including TypeSafe keys. Cover "Commit guardrails"; verify: `node --test tools/tests/hooks.test.mjs` passes
- [x] 3.6 [model:haiku] [after:-] Write `.github/workflows/verify.yml` and `tools/workflows.mjs`. Cover "Sparing CI"; verify: `node --test tools/tests/workflows.test.mjs` passes

## 4. Privacy

- [x] 4.1 [model:sonnet] [after:1.1,3.1,3.3] Write `bd.consent`: consent records, versions of their text, and the request gate. Cover "Explicit consent" and "Every request has a reason" as features; verify: `haemo test --suite privacy` passes, and every step scores above 0.5
- [x] 4.2 [model:sonnet] [after:4.1] Write log redaction and data deletion in `bd.consent`. Cover "Logs stay private"; verify: `haemo test --suite privacy` passes
- [x] 4.3 [model:sonnet] [after:1.2] Write the container test that runs a program in a network where a recorder answers every name. Cover "Nothing is collected by default" with a stand-in program until the app exists; verify: the test fails for a program that makes one request

## 5. Gate

- [ ] 5.1 [model:sonnet] [after:2.1,2.2,2.3,2.4,3.4,3.5,3.6,4.2,4.3] Add every check to `scripts/verify`, join the findings in `docs/findings.md`, and write AGENTS.md and CONTRIBUTING.md; verify: `scripts/verify --docker` exits 0 with trace strict for this change
