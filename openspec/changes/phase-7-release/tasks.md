# Tasks

- [ ] 1.1 [model:sonnet] [after:phase-6-desktop-app#4.2] Build libcurl from a pinned source with the smallest set of features, and check it for known problems; verify: "Known security problem in libcurl" passes
- [ ] 1.2 [model:sonnet] [after:1.1] Build the Linux archives in Docker with licences. Cover the rest of "Archives"; verify: those scenarios pass in empty containers on both architectures
- [ ] 1.3 [model:sonnet] [after:1.1] Write the release job for macOS, with optional signing; verify: a run by hand builds an archive that starts
- [ ] 1.4 [model:sonnet] [after:phase-6-desktop-app#4.2] Add the update check. Cover "Update check by choice"; verify: those scenarios pass
- [ ] 1.5 [model:haiku] [after:phase-6-desktop-app#4.2] Write the user guide: install, first download, accounts, privacy, and moving from JDownloader with what is missing; verify: every command in it runs in the container
- [ ] 1.6 [model:sonnet] [after:1.2,1.3,1.13] Write `scripts/prepare-release`. Cover "Released by a person"; verify: those scenarios pass
- [ ] 1.7 [model:opus] [after:1.4,1.5,1.6] Review the whole app against the privacy and security specs, and list what the owner must check by hand, real service accounts included; verify: `scripts/verify --docker` exits 0 with trace strict for this change
- [ ] 1.8 [model:sonnet] [after:1.7] Build the benchmark in `bench/`: the fake host with set delay, bandwidth and loss, both apps in containers with the same limits, and a script that runs each case in turn and saves raw results; verify: a short run of every case finishes for both apps, and every file is identical to the server's
- [ ] 1.9 [model:opus] [after:1.8] Run the benchmark in full, check the numbers for unfair setups, and write `docs/benchmarks.md` with a chart for each case; verify: a second full run gives medians within 10%, or the report says which do not
- [ ] 1.10 [model:opus] [after:-] Write the website in `site/`. Cover "Feature showcase", "Private website" and "Usable by everyone" with Node tests in a real browser; verify: those scenarios pass
- [ ] 1.11 [model:sonnet] [after:-] Write the packaging scripts for every installer in `packaging/` with a stand-in program, `installers.yml` and `pages.yml`, and extend `tools/workflows.mjs` to check them. Cover "Installers are not published by CI"; verify: that scenario passes, and the `.deb`, `.rpm` and AppImage of the stand-in install, start and go away in empty containers
- [ ] 1.12 [model:opus] [after:1.11,phase-2-engine#3.2] Try Windows on a GitHub runner: build and unit test every package, and open a window. Record what each part needs in `docs/findings/windows.md`; verify: every claim links to a run
- [ ] 1.13 [model:opus] [after:1.12,phase-6-desktop-app#4.2] Write the Windows versions of the parts that need one, and build the experimental installer. Cover "Experimental platform"; verify: that scenario passes, and the installed app downloads a file on the runner
