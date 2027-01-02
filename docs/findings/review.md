# Review of the whole app: privacy and security (phase 7, task 1.7)

**Result: two findings to fix before a release (1 and 2, both fixed), four medium ones, and smaller ones.** Nothing was found that sends data to anyone without the user's action while the settings are intact. The review itself changed nothing. What was fixed since is marked at each finding. Line numbers in a finding are from before its fix.

Reviewed on 1 January 2027 against commit `d9977ff` with the other agents' unfinished work at that moment. Line numbers are those of the checkout at the end of the review, and may move.

How each finding was shown:
- **App:** tried in the real program, built with `docker/app/build --test-plugins`, in a container without a way out, against servers of our own.
- **Test:** a test of `pkg/control` that failed, in a copy of the repository.
- **Read:** seen in the code only.

Left out, because they were being changed: the dialog for the passphrase, Click'n'Load at first start, `bdownloader start` for the link grabber.

## Findings

### 1. High: "Delete all app data" loses the download list, and then says "Nothing was deleted" (App)
- **Where:** `pkg/control/control.blood:232`. It removes all downloads from the list, with their `.part` files, before `bd.erase.delete_all` (`pkg/control/leaving.blood`) has decided whether it can delete at all.
- **What happens:** we had two unfinished downloads, one in a folder on a "disk" that was then taken away. The app said "Nothing was deleted. bDownloader cannot find your download folder … Connect its disk, or remove its downloads from the list, and try again." But the list was empty, also after the next start, and the `.part` file in the other folder (20 MB) was gone. The user cannot follow the advice either: nothing is in the list any more. By reading, the same happens if the system's store refuses or the data folder looks wrong.
- **Breaks:** privacy, "Download folder that cannot be found", "Wrong data folder", "System's store refuses". Their tests call `bd.erase` alone.
- **Fixed.** The app saves everything and ends, as at every other end. Then `bd.erase` looks at all folders and takes the secrets out of the system's store. Only after both worked, it deletes, and the `.part` files of the list first. If the store refuses half-way, what it had let go is put back. The note for an interrupted deletion is now 0600, and names the `.part` files too.
- **Proof:** `pkg/control/leaving_tests.blood` for the three refusals, which failed before the fix. `pkg/erase` for a store that refuses half-way and for kills. Scenarios "Unfinished downloads" and "Download folder that cannot be found". The real app: `docker/app/part-held`.

### 2. High for who uses a proxy: a damaged settings file makes downloads go on without the proxy (App)
- **Where:** `pkg/store` starts with empty settings if both copies are damaged (loaded at `pkg/control/lib.blood:133`), and `Settings.restore` (`pkg/model/settings.blood:139`) drops a proxy that has one value that is not allowed.
- **What happens:** a download ran through a proxy. We ended the app, damaged `settings.json` and its copy, and started it. The download went on at once and directly: the server saw 4 more requests, the proxy none. The notice says only that the state "starts empty", not that the proxy is gone. At that start it is also hidden behind the question about web pages until that is answered. With an empty proxy host the download also went on, and the notice says "its first value is used".
- **Fixed.** If any setting was lost, the app starts with everything paused: no download, no check of links, no check for a new version, no service. It says so before every question. Only "Start", after the message is closed, lets it go on. Setting a proxy lets links be checked, and downloads still wait for "Start". A restart does not forget it (`hold.json`). One value that cannot be read no longer resets the others.
- **Proof:** `pkg/control/holding_tests.blood`, which failed before the fix, and `pkg/store/settings_tests.blood`. Scenarios "Damaged settings" and "One setting that cannot be read" check the words and the values. That nothing is sent is proven by the first file and, in the real app, by `docker/app/part-held`.

### 3. Medium: turning on a proxy does not move transfers that are running (App)
- **Where:** `pkg/control/control.blood`, `use_proxy`, changes what the next request uses. `bd.runner.use_settings` (`pkg/runner/lib.blood:309`) does not touch running ones.
- **What happens:** four seconds after the proxy was saved, the running download had received 8 MB more directly, and the proxy had seen no request. The window says nothing about it. Who turns on a proxy to hide their address believes that it is used.
- **Fix:** when the proxy changes, stop running transfers and start them again, as pause and start do. Or ask first.

### 4. Medium: a crash in native code can leave passwords and links on the disk (App)
- **Where:** nothing in `apps` or `pkg` limits core dumps.
- **What happens:** with core dumps allowed, `SIGSEGV` and `SIGABRT` each left a file of about 500 MB in the current folder, with our archive password in clear text. Many distributions collect such files (`systemd-coredump`, `apport`), and some offer to send them. "Delete all app data" does not find them. An error that Blood itself notices (`bounds_check`) left none.
- **Breaks:** in spirit, privacy, "Crash": the details stay in a local file that names nothing.
- **Fix:** at the start of the app and its workers, `setrlimit(RLIMIT_CORE, 0)`, and on Linux also `prctl(PR_SET_DUMPABLE, 0)`. The second one also matters if a program collects the dumps, because the limit alone does not always stop that. Check that the worker and the crash watch still run. On Windows, look at Windows Error Reporting.

### 5. Medium: downloaded and unpacked files do not carry the system's "from the internet" mark (Read)
- **Where:** nowhere in `pkg` or `apps` is `com.apple.quarantine` or `Zone.Identifier` written.
- **What happens:** Gatekeeper and SmartScreen normally check a program only if it has this mark, as files from a browser do. A hostile server's program so gets one warning less. Not tried on macOS or Windows.
- **Fix:** set the mark on finished and on unpacked files, without the address of the file in it, which would be a trace. On Linux, write no `user.xdg.origin.url`.

### 6. Medium: an import can lose all settings and say that it worked (Test)
- **Where:** `pkg/control/serve.blood:206`. `use_values` returns without a word if one value is not allowed.
- **What happens:** the user has a watch folder, and JDownloader's download folder is above it. Each is fine alone, but not both. None of the imported settings is used, and there is no notice. By reading, `serve.blood:410` still counts them as imported.
- **Breaks:** JDownloader import, "Settings". It also matters for privacy: what the user believes to be set is not.
- **Fix:** return the refusal. The import then leaves out that one value and lists it under what was left out.

### 7. Low: a local link that waits is not checked when the user pastes it (Test)
- **Where:** `pkg/control/control.blood:453`. `Intake.add` forgets the old result, but the link's number stays in `c.asked`, so no server is asked.
- **Breaks:** watch folder, "User pastes a local link that waits". It is proven only in `pkg/intake`. Nothing unwanted is sent: the link just stays unchecked until the next start.
- **Fix:** take the numbers of `added.own` out of `c.asked`. Then look at `Gate.check_link` (`pkg/consent/gate.blood:223`) too: it takes the first entry for a link, and an older one "from a page" could win.

### 8. Low: an old answer can be recorded for another link (Test)
- **Where:** `pkg/control/serve.blood:238`, `reopen_intake`. New folders number the links anew. Answers that are still on their way have old numbers and are taken for the link that has the number now. The comment there says that this cannot happen.
- **What happens:** a link gets another link's state, name and size. With "Start downloads without asking" it may start without having been found online (this last part is read only).
- **Fix:** count the openings, and give each question that count. Drop answers with an old one.

### 9. Low: a data folder that is open to others stays open (App)
- **What happens:** with a data folder of mode 777 that was there before, the app started without a word and left the mode. The files in it are 0600, so nobody can read them, but other users can delete or swap them: settings, consents, the plugin list. The app makes the folder itself with 700, so this needs a folder that somebody else made or opened.
- **Fix:** at the start, set it to 700 as for the credentials, and refuse it if it belongs to somebody else. `deleting.json` (`pkg/erase/lib.blood:58`) is written with the default mode and names folders and accounts: write it with 0600.

### 10. Low: what the clipboard setting does not say (Read)
- **Where:** `pkg/window/settings/view.blood:202`, "Watch the clipboard". It is off at first.
- **What happens:** every link that is copied in any program is sent to its server at once, to see whether it is online. This tells the server the user's address, and can use up links that work once, such as those to reset a password. Passwords that a password manager marks as secret are read too, and then forgotten.
- **Fix:** say it under the switch: "Each link that you copy is checked with its server at once." Skip content with the hint `x-kde-passwordManagerHint` (Linux), `org.nspasteboard.ConcealedType` (macOS) or `ExcludeClipboardContentFromMonitorProcessing` (Windows).

### 11. Low: a check that waits can go out after consent was taken back (Read)
- **Where:** `pkg/control/updates.blood` and `jobs.blood`. The permit is made when the job is queued, and the slow queue can hold it for minutes.
- **Fix:** ask the gate again right before the request.

### 12. Low: text about a log that does not exist (App, Read)
- "Your data" says that a "log" is saved. The app writes none, and `bd.consent.Log` is used only by tests. So "Link with a token" and "Not in logs or state" are proven for a class that the app does not use. What is true is better: there is no log, and standard error stayed empty in our runs.
- **Fix:** drop the word, and the class or its tests. Test that the app's output is empty.

### 13. Windows only: folders are not accepted (Read)
- **Where:** `pkg/control/folders.blood:27` and `pkg/control/control.blood:332` want a path that begins with `/`. So no folder can be chosen on Windows, and "Open folder" does nothing. It fails safely.
- **Fix:** `bd.model.is_full_path`, which is there already.

### To know, no fix proposed
- `bdownloader LINK` and `xdg-open` have the link in their arguments, which other users of the computer can see while they run, unless the system hides that.
- Mesa keeps its shader cache in `~/.cache/mesa_shader_cache`. It names nothing of the user's, and "Delete all" leaves it.
- Behind a proxy, the proxy looks up names, so only the gate's check for private addresses applies.

## The specs, and where the real app does it
"App" is a test of the real program (`docker/app/run`, `scripts/privacy-test --app`) or our own run. "Package" means that the app calls the code (read), but only the package's tests prove it.

| Spec | In the app | Proof |
|---|---|---|
| Privacy: first start, no silent check, crash, added link, no identifying headers | wired | App |
| Privacy: consents | wired, see 11 | App for the update check, else package |
| Privacy: delete everything, download folder kept | wired | App |
| Privacy: the deletion is refused | wired, was broken, see 1 | App for the missing folder, else `pkg/control` |
| Privacy: deletion through links, killed while deleting | wired | Package |
| Privacy: link with a token | **no log in the app, see 12** | Package, for nothing |
| Saved state: damaged files | wired, lost the proxy, see 2 | App |
| Click'n'Load: foreign host name, private addresses, no start by itself | wired | App: 403 for other hosts, and nothing reached this computer by name, number or IPv4 |
| Click'n'Load: keys, sizes, port taken | wired | Package |
| Watch folder: jobs, folder that a job asks for | wired | App for the main ones, else package |
| Watch folder: pasted local link | **broken, see 7** | Test: fails |
| Transfers: redirect into the user's network | wired | App: refused to `127.0.0.1`, to a name for it, to `[::ffff:127.0.0.1]` and to `file:` |
| Transfers: proxy with a password, proxy that refuses | wired, see 3 | App |
| Accounts: add, use, not in state | wired | App |
| Accounts: passphrase | being changed | Left out |
| Accounts: Keychain | wired | Package. Never on a real Mac by us |
| Premium services: notice before adding, next service, limits | wired | Package, with stand-in services |
| Captchas: limits for pictures, text captcha | wired | App for the text, else package |
| Plugins: hosts, secrets, time, memory, workers | wired | App for one file plugin, else package |
| Plugins: update, other author, changed file, removal | wired | Package and `pkg/control` |
| Extraction: limits, question | wired | App |
| Extraction: paths, links, passwords | wired | Package |
| Import: preview, nothing starts by itself | wired | App for one folder, else package |
| Import: settings | **see 6** | Test: fails |
| Command line: another user | wired | Package: the socket is 0600 in a folder of 700 (App), and both sides check the user |
| Update check: consent, by hand, what is sent | wired | App |

## Sound
**Tried in the real app:**
- A login in a link (`user:password@`) reaches neither the server nor any file in the home folder.
- State files, the list, the crash file and the socket are 0600, the folders that the app makes are 700.
- Links that we put in place of `downloads.tmp`, `intake.tmp`, `crash-new.txt`, the download's file and its `.part` were not followed. The file behind them stayed as it was.
- Standard error stayed empty. The crash file names the kind of error, the place in the program and its functions.
- The app listens only on `127.0.0.1:9666` when Click'n'Load is on. The container had no IPv6.

**Read:**
- The window loads no icon, font or picture from the network. Only captcha pictures come from plugins, and their size is looked at before they are decoded.
- The page for a new version is built by the app, not taken from the answer. `xdg-open` gets only `https` pages and folders that the app knows.
- Notifications name nothing unless the user wants it. Password fields give the accessibility tree no text.
- The Linux package registers no kind of link and no file type, so a web page cannot start the app with a link.
- The import reads no accounts of JDownloader.

## What the owner must check by hand before a release
Use a build of the release candidate, not of the checkout. Never put a real key into a file of the repository, a test or a chat.

1. **Real-Debrid, TorBox, Premiumize, each with an account of your own.**
   1. Accounts, add the service. Read the notice: does it say what the service will see? Cancel, and check that no account was added.
   2. Add it again with a wrong key, then with the right one. Does it show the right end date?
   3. Download one file of a supported host, more than 100 MB. Pause it, close the app, start it, go on. Compare the size.
   4. Add a link of a host that the service does not know. Does the app say so?
   5. Run `grep -rF 'THE-KEY' ~/.local/share/bdownloader ~/.cache` with a space before the command, so that the shell does not keep it. Without a passphrase it may be only in the credentials folder, with one nowhere.
   6. Remove the account, and repeat the `grep`. Then revoke the key on the service's page, if it has one.
2. **Terms.**
   1. TorBox: ask for written permission for a public application, and keep the answer. It also wants public terms of service and a privacy policy. `docs/protocols/torbox.md` calls this a blocker. Without an answer, leave TorBox out of the release.
   2. Premiumize: its terms forbid sharing the API key "or any other means that could give third parties access", and pairing apps "that are not used exclusively by you". They say that apps which Premiumize has not approved are at the user's own risk (`docs/protocols/premiumize.md`, "Terms"). Ask whether an app on the user's own computer, which sends the key only to Premiumize, is allowed. Keep the answer. Until then, leave it out, or say this in the notice.
   3. Real-Debrid: no sentence about such apps was found. Read the terms again on the day of the release.
3. **Visual Studio licence.** Open the licence of the edition that builds the release (the GitHub runner's). Read "Distributable Code" and the list that it links to. Check that `VCRUNTIME140.dll` and `VCRUNTIME140_1.dll` are on it, that they are shipped unmodified, and what it asks of our own licence text. We have not read it.
4. **Signing.**
   1. macOS: with a Developer ID, run `codesign --verify --deep --strict --verbose=2 bDownloader.app`, `spctl -a -vv bDownloader.app` and `xcrun stapler validate bDownloader.app`. Then download the archive with a browser on another Mac and open it.
   2. Windows: `signtool verify /pa /v FILE.msi`. Download it with a browser, and note what SmartScreen says.
   3. If you do not sign: does the install page say exactly what the user will see?
   4. All systems: compare the published checksums with files that you downloaded yourself.
5. **A real Mac.**
   1. Install, start, add an account. Keychain Access must have an entry under the app's name. Remove the account: the entry must be gone.
   2. Start the app, lock the Keychain, and try to delete all data. After finding 1 is fixed, the list must still be there if macOS refuses.
   3. Download a program. `xattr -l FILE` shows whether finding 5 is fixed.
   4. Sleep and wake during a download.
6. **A real Windows, 10 and 11.**
   1. Install as a normal user, without Visual Studio on the computer.
   2. Choose a download folder on another drive (finding 13).
   3. Run `icacls "%LOCALAPPDATA%\bDownloader"` and use the folder that the app really has. Only you, SYSTEM and Administrators may be there.
   4. Download a program. `Get-Item FILE -Stream *` shows whether finding 5 is fixed.
   5. Uninstall. What is left, and does the guide say so?
7. **A screen reader:** VoiceOver on macOS (Cmd+F5), Narrator on Windows (Ctrl+Win+Enter). With the screen off, add a link, start it, answer a question and add an account. A password field must not be read out. On Linux there is no support, and the guide says so.
8. **GNOME and KDE, each on Wayland and X11.**
   1. Is there a title bar, and can the window be moved and closed?
   2. Copy a link in the browser with "Watch the clipboard" on, then off. With it off, nothing may arrive.
   3. Copy a password from your password manager with it on. Nothing may appear in the app.
   4. Open folder, and the page of a new version.
   5. Crash it: `kill -SEGV PID`, then `coredumpctl list` (finding 4).
9. **The network, once on each system.** Record with Wireshark for 30 minutes after a first start, without touching the app. There must be no packet of it, not even a DNS question.

## What this review did not look at
- macOS, Windows, arm64, GNOME, KDE, a screen reader, a GPU, real services. Nothing of them ran.
- The three things that were being changed.
- Hostile archives, plugins and captchas in the real app. Our first review tested the packages (`security-review.md`), and here we only read how the app calls them.
- Another user of the same computer as a real second user: we only looked at modes and read the code.
- The system's store that refuses, in the real app.
- What Blood's own libraries, AWS-LC, libcurl or the drivers do, and the release jobs in CI.
