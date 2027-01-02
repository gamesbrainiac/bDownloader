# Real-Debrid

Task P4AP-102. Official pages read on 2027-01-01 (no account, no API calls):
[API](https://api.real-debrid.com/), [terms](https://real-debrid.com/terms).
Claims without another note come from the API page. Example values are made up.

## Basics
- Base URL `https://api.real-debrid.com/rest/1.0/`; sign-in endpoints under
  `https://api.real-debrid.com/oauth/v2/`.
- `Authorization: Bearer <token>`. An `auth_token` URL parameter also works; do not use it.
- Success is usually HTTP 200 with JSON. Dates are JavaScript `toJSON` strings.

## Signing in
**Device flow for open-source apps** (no registration, no secret shipped):
- The shared client ID for open-source apps is `X245A4XAIBGVM`, with scopes `unrestrict`,
  `torrents`, `downloads`, `user`. It "can have stricter limits than service limits".
1. `GET /device/code?client_id=..&new_credentials=yes` gives `device_code`, `user_code`, `interval`
   (5), `expires_in` (1800), `verification_url` (`https://real-debrid.com/device`).
2. Every 5 s, `GET /device/credentials?client_id=..&code=<device_code>`. It errors until the user
   agrees, then gives a `client_id` and `client_secret` bound to that user.
3. `POST /token` with those two, `code=<device_code>`,
   `grant_type=http://oauth.net/grant_type/device/1.0`. Gives `access_token`, `expires_in`,
   `refresh_token`.
4. Refresh: the same `POST /token` with `code=<refresh_token>`.

"You should not redistribute the credentials." Store them like passwords.

**Private API token** (at <https://real-debrid.com/apitoken>, an address seen only in a search
summary, unconfirmed): the API page warns
"Never ever use your private API token for public applications". Offer the device flow only.

## Account check
`GET /user` gives `type` ("premium" or "free"), `premium` (seconds left), `expiration`, `points`,
and also `username` and `email`: do not store or log those.
```json
{"id": 42, "username": "x", "email": "x@example.test", "type": "premium",
 "premium": 666666, "expiration": "2032-06-06T04:42:42.000Z", "points": 10}
```
Traffic: `GET /traffic` gives, per limited host: `left`, `bytes`, `links`, `limit`, `type` ("links",
"gigabytes", "bytes"), `extra`, `reset` ("daily", "weekly", "monthly").

## Supported hosts
`GET /hosts/domains` (domain list) and `GET /hosts/regex` (link patterns), both without sign-in.
`GET /hosts/status` gives per host `supported` (0/1) and `status` ("up", "down", "unsupported").
The list of domains does not say what kind of site each is. On 2027-01-02 it had 282 names: file hosts, and 13 sites
for video and music, such as `youtube.com`. The plugin leaves those out, by its list `MEDIA_SITES`. It had no general
site such as `github.com`.

## Link to direct link
1. Match the host list. If unsupported, send nothing.
2. `POST /unrestrict/link` with `link`, optional `password`, `remote` (0/1, "use Remote traffic").
3. The answer has `download` (direct link), `filename`, `filesize` (0 if unknown), `chunks` ("Max
   Chunks allowed"), `crc`. Some hosts (YouTube) answer with `alternative` links too.
```json
{"id": "A1", "filename": "file.bin", "filesize": 1048576, "host": "bighost.test",
 "link": "https://bighost.test/f/1", "chunks": 8, "crc": 1,
 "download": "https://dl.example.test/d/abc/file.bin", "streamable": 0}
```
4. Download `download` with at most `chunks` connections (our reading of the field name).

No "file is not ready" step exists for hoster links. (`/torrents` fetches first; out of scope.)

## Errors
HTTP 4xx or 5xx with `error` (text) and optional `error_code` (use the number).
```json
{"error": "hoster_unavailable", "error_code": 19}
```
| Codes | Meaning | App |
|---|---|---|
| 5, 34 | slow down, too many requests | wait |
| 8 | bad token | refresh once |
| 9, 14, 15, 22 | permission denied, account locked or not activated, IP not allowed | show it |
| 16, 17, 18, 19 | host unsupported, maintenance, limit reached, unavailable | next service |
| 20 | not available for free users | show it |
| 23, 36 | traffic exhausted, fair usage limit | next service, or wait |
| 24, 35 | file unavailable, infringing file | fail the link |
| 25 | service unavailable | retry later |

## Limits and rules
- "The API is limited to 250 requests per minute, all refused requests will return HTTP 429 error and
  will count in the limit (bruteforcing will leave you blocked for undefined amount of time)".
- **Too many requests sends:** HTTP 429. No `Retry-After` or wait time is documented (live headers
  not checked).
- Connections per file: the `chunks` field.
- IP: only error 22 is documented. A one-IP rule seen in a
  [community copy](https://github.com/debridmediamanager/awesome-debrid/discussions/7) is unconfirmed;
  neither the terms nor any official page read states it.

## Terms
No sentence on third-party apps or automation was found. The API page offers a flow for "opensource
apps or a script". On sharing ([terms](https://real-debrid.com/terms)):
- "The User's account is for personal use only. Only the individual who holds the account is allowed
  to connect on it. Connections to the User's account are recorded so that we can detect account
  sharing."
- "Any account sharing or generated links sharing will lead to a suspension of the User account."
- "The User certifies that he will not use a dedicated server, VPS or any cloud service on our service
  other than by using his Remote Traffic (which is in addition to the subscription)."

## Open points for the owner
1. Confirm using the shared open-source client ID (recommended) rather than registering an app.
2. bDownloader on a server or VPS needs `remote=1`. Recommend: off, with a setting.

## Spec scenarios at risk
"Too many requests": no wait time to follow; see the wording proposed in `premiumize.md`.
"Wrong password": there is no password, only a sign-in that is refused. None is impossible.
