# Tasks

## 1. Base

- [x] 1.1 [model:haiku] [after:phase-1-foundation#5.1] Scaffold `pkg/accounts`, `pkg/secrets` and `plugins/{fakehost,realdebrid,torbox,premiumize}`, and the four suites, each with an empty World; verify: `scripts/verify` exits 0
- [x] 1.2 [model:sonnet] [after:-] Read the official API documentation of Real-Debrid, TorBox and Premiumize, and record sign-in, supported hosts, link requests, errors and limits in `docs/protocols/`. Check each service's terms for use by third-party apps; verify: every claim links to an official page, and open points are listed for the owner
- [x] 1.3 [model:opus] [after:1.1,phase-2-engine#2.1] Design the plugin interface in `pkg/plugin` and the worker process that runs it, and a harness that runs a plugin against a script. Measure the worker's cost and check a memory limit; verify: a sample plugin with a wait, a captcha and an account passes, in the worker and in the harness

## 2. Plugin host

- [x] 2.1 [model:sonnet] [after:1.1,1.3] Choose plugins and generate the registry. Cover "Choosing a plugin"; verify: those scenarios pass
- [x] 2.2 [model:opus] [after:2.1,2.5] Run plugins in the worker and within their limits. Cover "Limited plugins", apart from the manifest; verify: those scenarios pass, and a container test kills the worker during a download
- [x] 2.5 [model:sonnet] [after:1.1] Add the manifest rules for plugins to `tools/access.mjs`. Cover "Plugin that widens its own access"; verify: a test breaks each rule once, with the cases from `docs/findings/plugins/run.sh`
- [x] 2.3 [model:sonnet] [after:1.1] Extend `apps/fakehost` with pages, waits, limits, accounts and captchas; verify: a script walks through each
- [x] 2.4 [model:sonnet] [after:2.2,2.3] Write the fake host's plugin. Cover "Clear results"; verify: those scenarios pass

## 3. Accounts

- [x] 3.1 [model:opus] [after:1.1] Write `bd.secrets` for Keychain and file, with the passphrase. Cover "Credentials are protected"; verify: those scenarios pass, and a container test checks the file's mode
- [x] 3.2 [model:sonnet] [after:1.3,3.1] Manage accounts. Cover "Managing accounts"; verify: those scenarios pass
- [x] 3.3 [model:sonnet] [after:2.4,3.2] Use accounts for downloads. Cover "Using accounts"; verify: those scenarios pass

## 4. Captchas

- [x] 4.1 [model:sonnet] [after:1.3] Write the captcha queue. Cover both captcha requirements; verify: those scenarios pass

## 5. Services

- [x] 5.1 [model:sonnet] [after:1.2,3.3] Choose between services, show the notice and keep to limits. Cover "The user's order", "Agreement to share links" and "Service limits" with a scripted service; verify: those scenarios pass
- [x] 5.2 [model:sonnet] [after:1.2,1.3] Write the Real-Debrid plugin. Cover "Link through Real-Debrid"; verify: it passes with recorded answers
- [x] 5.3 [model:sonnet] [after:1.2,1.3] Write the TorBox plugin. Cover "Link through TorBox" and "File is not ready yet"; verify: they pass with recorded answers
- [x] 5.4 [model:sonnet] [after:1.2,1.3] Write the Premiumize plugin. Cover "Link through Premiumize"; verify: it passes with recorded answers
- [x] 5.5 [model:sonnet] [after:5.3] Leave the TorBox plugin out of release builds until `docs/protocols/torbox.md` records TorBox's written permission; verify: a release build without that record has no TorBox plugin, and a test build has it
- [x] 5.6 [model:opus] [after:5.5,phase-6-desktop-app#5.1] Let a captcha whose time runs out wait for the user: ask the host for a new one only when the user wants it, and nothing while nobody is there. Change "Captcha runs out" in the spec to that; verify: a test with a fake clock shows no request for hours, and one after the user asks

## 6. Gate

- [x] 6.1 [model:opus] [after:4.1,5.2,5.3,5.4,5.5,phase-3-link-grabber#5.1] Review secrets, plugin limits and redirects for security, and fix what is found; verify: `scripts/verify --docker` exits 0 with trace strict for this change
