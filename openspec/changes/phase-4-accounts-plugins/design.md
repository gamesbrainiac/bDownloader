# Design

## Plugins
A plugin is a package with `caps: []`, a constant `MANIFEST` and a function `step(Call) -> Step`. `pkg/plugin/lib.blood` is the guide for authors, and `sample_tests.blood` a whole plugin. A call says what the task is and what happened last. The step says what is next:
- Go on with: `Ask` (a request), `Wait`, `NotReady` (the service still fetches the file), `ShowCode` (sign-in on a page), `Captcha`
- End with: `Ready` (the file), `Account`, `Hosts`, `Failed` with a reason that says what the app does next

The tasks are `Download`, `SignIn`, `CheckAccount` and `ListHosts`. A plugin keeps nothing between calls: what it needs goes into the step's `then`, which comes back. So any worker can take any call, and no link's data stays in it.

`bd.plugin.Run` is the app's side, without any access of its own. It takes each step as untrusted input, and `bd.consent` decides about each request:
- Requests go to the hosts in the manifest and to the link's own host. Redirects between them are followed. A redirect elsewhere goes back to the plugin as an answer, which is often the file's link.
- Only the final download link may be on any host, because services hand out links on hosts that change.
- A plugin names a secret, and the app puts it into the URL, a header or the body when it sends the request, over `https` and only to a host of the manifest. After a redirect to another host, no secret, header or body goes along.
- In a sign-in the plugin says where the answer has secrets. The app stores them, and the plugin gets `(secret)`. Known secrets of 6 characters or more are also taken out of every answer and message. Cookies never reach a plugin.
- A picture for a captcha is fetched by the app and never goes through the plugin.
- While a service fetches a file, the app asks after 10 seconds and then less and less often, up to every 15 minutes, so that 50 requests are enough for about 8 hours.

The registry is a generated file that lists the packages in `plugins/`. Its entries have the type `fn(Call) -> Step`, and the compiler refuses a function there that needs any service. `Call` and `Step` are plain data, never functions, because a function would carry the host's access with it.

**One worker process.** Plugins run in a second process of the same program, which has no access to credentials it is not given. Inside one process, Blood can neither stop an endless loop nor survive a crash such as an index out of range, and a changed web page can cause both. Calls and steps go through pipes as JSON, never through arguments, which other users can see. If a step takes over 5 seconds or the worker crashes, that link fails, and the worker starts again with the next call. It starts in about 5 ms, a call takes well under 1 ms, and on Linux it may use 512 MB of addresses. Expect no such limit on macOS, which was not tried. The worker gets an empty environment, and what it prints to stderr is dropped, because a crash can print parts of a page.

**Manifest rules**, checked before any code runs: `caps: []`, no `test_caps`, `ffi` or `src`, dependencies only from a short list, no `allow_ffi` or `allow_callbacks` on the way to a plugin, only the plugin's own namespace, and no `dbg`, which could print credentials.

A plugin that asks for more than 50 requests for one link is stopped. Signing in may use 400, because the app asks every few seconds whether the user has entered the code. The findings behind this are in `docs/findings/plugins.md`.

## Secrets
| Platform | Where |
|---|---|
| macOS | Keychain, through `ui.desktop`'s `CredentialHost` |
| Linux | A file only the user can read (0600) |

Blood has no Linux keychain support. Encrypting the file with a key stored beside it would only look safe, so the app says plainly how credentials are stored. The user can set a passphrase, and then the file is encrypted (Argon2id and an authenticated cipher), and the app asks at start.

In memory, credentials are `std.Redacted`, so they cannot be printed by accident.

## Premium services
Each turns a link to a supported host into a direct link. The service sees that link. The app says so when the account is added, and adding the account is the agreement.

The services' APIs must be read from their official documentation before code is written (task 1.2). We have only seen second-hand descriptions. Tests use recorded, cleaned answers. The owner checks each service by hand with a real account before release. No credentials are ever in the repository or in CI.

## What the services ask for
From their official pages, in `docs/protocols/`. Details there win over this summary.
| | Real-Debrid | TorBox | Premiumize |
|---|---|---|---|
| Sign-in | Device flow with its shared client ID for open-source apps | Device flow | API key |
| Too many requests | 429, no wait documented | 429 with `Retry-After` | 200 with `rate_limit_reached`, no wait documented |
| Connections for one file | Its `chunks` field | 4, our choice | 4, our choice |

**TorBox forbids public applications without its written permission**, and asks for published terms and a privacy policy. Only the owner can ask for it. Until then the plugin is built and tested with a scripted service, but is not in releases.

## Test layers
Acceptance with the scripted `Transfer` layer for all four. Container tests use the fake host for accounts and captchas. Real services are a manual check.
