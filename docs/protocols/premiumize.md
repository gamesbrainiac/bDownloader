# Premiumize

Task P4AP-102. Official pages read on 2027-01-01 (no account, no API calls):
[API](https://www.premiumize.me/api), [terms](https://www.premiumize.me/legal),
[fair use](https://www.premiumize.me/help/article/download-limit),
[devices](https://www.premiumize.me/help/article/device-limit).
Claims without another note come from the API page. Example values are made up.
**[live]** marks what real answers showed on 2027-01-02, see "Checked with a real account".

## Basics
- Base URL `https://www.premiumize.me/api`.
- `Authorization: Bearer <API key or access token>`. Do not use the old `apikey=` or `pin=` forms.

## Signing in
- **API key**, copied from the account page. Nothing to register. Recommended.
- **OAuth 2.0**: needs a registered client (`client_id`), with scope `full` only. Authorization code
  with PKCE is their recommended way and needs no secret in the app. Device code:
  1. `POST https://www.premiumize.me/token` with `response_type=device_code`, `client_id` gives
     `verification_uri`, `user_code`, `device_code`, `expires_in` (600), `interval` (5).
  2. Poll the same URL with `grant_type=device_code`, `code=<device_code>`, `client_id`. Waiting is
     HTTP 400 `authorization_pending`; also `slow_down`, `access_denied`, `invalid_grant`.

## Account check
`GET /account/info`: `premium_until` (Unix time, null for free), `limit_used` (fair-use share, 0 to
1), `booster_points`, `customer_id` (a text), and `space_used` (a whole number) [live].
```json
{"status": "success", "customer_id": "1", "premium_until": 1830000000,
 "limit_used": 0.25, "booster_points": 0}
```

## Supported hosts
`GET /services/list`: `directdl` (instant link), `queue` (fetched into the cloud first), `cache`,
`fairusefactor`, `aliases`, `regexpatterns` (both "Best-effort, no completeness guarantee").
`directdl`, `queue` and `cache` have only each host's main name. `aliases` maps it to all of its names, and
the main name is mostly among them. Some lists are empty [live]. So take the aliases of the `directdl` hosts too.
On 2027-01-02 all 19 `directdl` hosts were file hosts, so nothing is left out.

## Link to direct link
1. Match against `directdl` (or `queue`) with `aliases`, `regexpatterns`. If neither, send nothing.
2. `directdl` host: `POST /transfer/directdl` with `src`. Download each `content[].link`.
```json
{"status": "success",
 "content": [{"path": "file.bin", "size": 1048576, "link": "https://dl.example.test/x/file.bin"}]}
```
3. `queue` host: `POST /transfer/create` with `src`, optional `password`; gives `id`.
4. Poll `GET /transfer/list`: `status` (queued, running, finished, seeding, error), `progress` (0 to
   1), `message`.
5. When finished: `GET /item/details?id=<file_id>` gives `link`. If the result is a folder,
   `GET /folder/list?id=<folder_id>`. This stores the file in the user's cloud
   (`POST /item/delete`, `POST /transfer/delete` remove it).

## Errors
"The HTTP status is 200 for normal responses including business-logic errors." Check `status`.
```json
{"status": "error", "message": "Too many requests.", "code": "rate_limit_reached"}
```
| Code | App |
|---|---|
| `authentication_failed`, `permission_denied` | show it |
| `service_unsupported`, `service_down`, `service_limit_reached` | next service |
| `account_limit_reached` (points or active jobs used up) | next service, or wait |
| `rate_limit_reached` | wait |
| `link_generation_failed` | next service, or retry with delay. Also sent for a host in `directdl` that Premiumize has no account for now: "Currently no account for this hoster found." [live] |
| `transient_error`, `unknown_error` (500) | retry with delay |
| `not_found`, `invalid_request`, `permanent_error` | fail the link |
| `semi_permanent_error` | wait |

## Limits
- **Too many requests sends:** HTTP 200 with `rate_limit_reached`. No number, `Retry-After` or wait
  time is documented, and answers that succeed have no header about limits [live].
- Fair use: "1 point is equivalent to 1 GB of traffic"; 1,000 points at most, 100 more daily; some
  hosts have a daily limit. When points are charged is not stated; ask for a link just before
  downloading.
- Connections per file: not stated for `directdl` (ZIP links: "a single connection").
- Devices: "an unlimited number of devices, and parallel use is also possible and permitted", for
  you and your household.

## Checked with a real account (2027-01-02)
With `docker/premium_live/run`: the real plugin in the app's worker process, accounts, network (libcurl, through
a proxy) and engine.

| | Result |
|---|---|
| Account check | As noted. 0.3 to 0.6 s. `premium_until` is a whole number |
| Host list | `aliases` was ignored by the plugin, so links to other names of a host were not sent. Fixed |
| Wrong key | Status 200, `{"status":"error","message":"Not logged in.","code":"authentication_failed"}`. The plugin says that the login is refused |
| `directdl` | The request is understood. For a MediaFire link it gave `link_generation_failed`, twice, minutes apart |

Not checked: a direct link and its file, the fields of `content[]`, the download host, free accounts, and every
other error code.

## Terms ([legal](https://www.premiumize.me/legal), updated 19. November 2026)
Third-party apps: "The use of applications provided by third parties and not approved by
Premiumize.me is at your own risk." Also: "The use of the Premiumize.me service is officially
supported only with applications developed, provided or expressly recommended by Premiumize.me."
Sharing, under "you agree not to": "share your Premiumize.me account, the associated services or
associated accounts with external providers", including "Sharing login information such as e-mail
address/customer-id and password, API Key, login cookies or any other means that could give third
parties access to your account", "Pair apps, tools, and programs that are not used exclusively by
you" and "Sharing personalized/generated download links".
Addresses: "use the Service with several IPs in a short time period (e.g., but not limited to,
frequent VPN server changes or the use of TOR)". No sentence on automation was found.

**Decision of the owner, 2027-01-02:** Premiumize is a plugin like any other, no written permission is needed for
it, and it is in releases. Premiumize has given no permission. The quotes above stay as they are.

## Open points for the owner
1. Sign-in: recommend the API key; OAuth only if you register a client.
2. Cloud transfers for `queue` hosts: recommend yes, after asking the user, then delete.
3. Connection cap (recommend 4).

## Spec scenarios at risk
"Too many requests" says "waits as asked", but Premiumize (and Real-Debrid) name no wait. Proposed:
> **WHEN** a service answers that there were too many requests
> **THEN** the app sends it nothing more until the wait it named has passed, or, if it named none,
> for 60 seconds, doubled on each repeat up to 15 minutes, and the download shows why it waits
