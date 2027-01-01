# Security and privacy review (task 6.1, P4AP-601)

**Result: no serious finding, three medium ones, two smaller ones.** All are fixed. The reviewer has not looked at the fixes for 1, 2 and 5 again.

Reviewed on 1 January 2027 by an agent that had not seen the code, as an attacker would look at it: a website, a server, a plugin, a file in the watch folder. In scope: `pkg/secrets`, `accounts`, `consent`, `net`, `curl`, `engine`, `plugin`, `pluginhost`, `worker`, `wasm`, `grabber`, `intake`, `extract`, `importer` and `store`. Each finding was shown by a test that failed, in a copy of the repository on Linux with Blood 0.0.30. No real service was contacted.

## Findings
| | What | Decision |
|---|---|---|
| 1, medium | A job file in the watch folder counted as links that the user added. So it could make the app contact private addresses, also when the app had downloaded the job file itself. | Fixed: job files have their own source, and a private address needs the user's start. A watch folder cannot be a download folder. |
| 2, medium | The same for a link that is copied while clipboard watching is on. It is off by default. | Fixed: the clipboard has its own source, with the same rule |
| 3, medium | A plugin's pages and files followed a redirect from `https` to `http`. Somebody on the way could then read or change them. Direct downloads already refused this. | Fixed: refused with the same words, `connection is not secure enough`. A plugin may still name an `http` link itself. |
| 4, low | A plugin could see part of a secret that had another secret in it, and a whole one that a page showed as HTML | Fixed: overlapping secrets are hidden as one, also in HTML, addresses, forms, JSON and base64 |
| 5, minor | A login in a link (`user:password@`) was saved in clear text with the download | Fixed: logins are taken out of links, and the user is told |

What finding 4 leaves: a secret is not found in two of these forms at once, in base64 together with other text, or if the page shortens it. A hidden secret of less than 3 characters stops the plugin before it starts. Longer ones are hidden wherever they stand, which can spoil a page for the plugin if the password is a common word.

## Sound
**Tested:**
- JSON nested up to a million deep, absurd `Retry-After` dates and huge `Content-Range` values cause no crash.
- The native layer refuses a link from a page to this computer, in the forms tried: by name, in octal, and as IPv4 in IPv6. It sends nothing for a link with a login.

**Read only:**
- **Hosts:** the gate's rules for ports, upper case, trailing dots and redirects into private networks. Both network layers check the address again when they connect. curl ignores proxy variables and checks certificates.
- **Click'n'Load:** listens on this computer only, wants the exact `Host`, has limits, and starts nothing by itself.
- **Plugins:** limits on time, steps, requests, size and memory. Secrets only go over `https` to hosts of the manifest. Installed plugin files are checked by hash, and can import nothing.
- **Files:** the vault (0600, no links, a new nonce each time, never falls back to clear text), paths, links and limits in archives, file names from servers, and the import from JDownloader.

## Look at again
- **When the desktop app exists:** how it passes on the proxy, what it logs, what a crash leaves behind, and how it decodes captcha pictures, which needs a limit on pixels
- **Behind a proxy:** only the gate's check for private addresses applies, because the proxy looks up the name
- **Findings 1, 2 and 5**: their fixes
- **Not tried:** macOS with its Keychain, Windows, the real 7-Zip, the container suites, real services, and another user of the computer who races for files
- **Only read:** the system call filter in `pkg/wasm/rights.c`. Its macOS part never ran. The WebAssembly runtime itself was not reviewed.
