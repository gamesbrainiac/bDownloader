# Design

## Plugins
A plugin is a package with `caps: []`. It is a state machine: the host gives it an event, and it answers with the next step:
- `Request { .. }`: make this request and give me the answer
- `AskCaptcha { .. }`, `Wait { seconds }`, `NeedAccount`
- `Ready { request, name, size, connections }`: download this
- `Failed { reason }`

The host makes the requests, so it can limit them. A plugin declares its host names. Requests to others are refused, apart from the final download link, because services hand out links on hosts that change. Cookies and credentials are only sent to declared hosts.

The registry is a generated file that lists the packages in `plugins/`. A plugin that runs for too long or asks for more than 50 requests for one link is stopped.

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

## Test layers
Acceptance with the scripted `Transfer` layer for all four. Container tests use the fake host for accounts and captchas. Real services are a manual check.
