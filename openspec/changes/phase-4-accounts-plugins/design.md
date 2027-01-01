# Design

## Plugins
A plugin is a package with `caps: []`. It is a state machine: the host gives it an event, and it answers with the next step:
- `Request { .. }`: make this request and give me the answer
- `AskCaptcha { .. }`, `Wait { seconds }`, `NeedAccount`
- `Ready { request, name, size, connections }`: download this
- `Failed { reason }`

The host makes the requests, so it can limit them. A plugin declares its host names. Requests to others are refused, apart from the final download link, because services hand out links on hosts that change. Cookies and credentials are only sent to declared hosts.

The registry is a generated file that lists the packages in `plugins/`. Its entries have the type `fn(Event) -> Step`, and the compiler refuses a function there that needs any service. `Event` and `Step` are plain data, never functions, because a function would carry the host's access with it.

**One worker process.** Plugins run in a second process of the same program, which has no access to credentials it is not given. Inside one process, Blood can neither stop an endless loop nor survive a crash such as an index out of range, and a changed web page can cause both. Events and steps go through pipes as JSON, never through arguments, which other users can see. If a step takes over 5 seconds or the worker crashes, that link fails, and the worker starts again. Task 1.3 measures the cost and checks a memory limit.

**Manifest rules**, checked before any code runs: `caps: []`, no `test_caps`, `ffi` or `src`, dependencies only from a short list, no `allow_ffi` or `allow_callbacks` on the way to a plugin, only the plugin's own namespace, and no `dbg`, which could print credentials.

A plugin that asks for more than 50 requests for one link is stopped. The findings behind this are in `docs/findings/plugins.md`.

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
