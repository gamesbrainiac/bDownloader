# TorBox

Task P4AP-102. Official pages read on 2027-01-01 (no account, no API calls): API docs
[errors](https://api-docs.torbox.app/docs/errors), [rate limits](https://api-docs.torbox.app/docs/rate-limits),
[authentication](https://api-docs.torbox.app/docs/authentication),
[web downloads](https://api-docs.torbox.app/docs/web-downloads); TorBox's official SDK
[`@torbox/torbox-api` 9.4.2026122503](https://www.npmjs.com/package/@torbox/torbox-api/v/9.4.2026122503)
(**[SDK]**, field names). `support.torbox.app` is not allowed here and was not read. Examples are made up.
**[live]** marks what real answers showed on 2027-01-02, see "Checked with a real account".

## Basics
- Base URL `https://api.torbox.app`, paths start with `/v1/api`. `Authorization: Bearer <API key>`.
- Every answer is `{"success": bool, "error": code or null, "detail": text, "data": ...}`.
- "The key gives full access to your account".

## Signing in (no registration or secret)
- **API key** from <https://torbox.app/settings>.
- **Device flow:** `GET /v1/api/user/auth/device/start?app=bDownloader` gives `device_code`, `code`,
  `interval`, `expires_in`, `verification_url`, `friendly_verification_url` [SDK]; valid 10 minutes.
  Poll `POST /v1/api/user/auth/device/token` with `device_code` until `data.access_token`.
  While waiting: `DEVICE_CODE_NOT_USED`; after use: `DEVICE_CODE_USED`.
- Also OAuth 2.0 with PKCE and open client registration (`POST https://api.torbox.app/register`).
  The token is the user's API key: no refresh token, no expiry.

## Account check
`GET /v1/api/user/me` [SDK]: `plan` (0 free, 1 Essential, 2 Pro, 3 Standard), `premium_expires_at`,
`is_subscribed`, `cooldown_until`, `total_bytes_downloaded`. No "traffic left" field.
It also returns the e-mail address, twice, and a customer number: do not store or log them. Times are like
`2030-01-02T00:00:00Z` [live].

## Supported hosts
`GET /v1/api/webdl/hosters` [SDK] (key optional, needed for true usage): `name`, `domains`, `regex`,
`status`, `note`, `per_link_size_limit`, `daily_link_limit`/`_used`,
`daily_bandwidth_limit`/`_used` (0 means unlimited). Also `type`, which is `hoster` or `stream` [SDK]. `stream`
is for sites with video and music. `hoster` has sites too that give their files to everybody at a plain address,
such as `github.com`, `archive.org` and `huggingface.co` [live, 2027-01-02]. TorBox is not told about links to those,
because the app can download them itself: the plugin leaves out the sites in its list `GENERAL_SITES`, which is written
by hand from the answer of that day. A site of that kind that TorBox adds later is sent until it is in that list.
```json
{"success": true, "error": null, "detail": "ok",
 "data": [{"name": "Bighost", "domains": ["bighost.test"], "status": true,
           "daily_link_limit": 10, "daily_link_used": 2}]}
```

## Link to direct link
1. Match the host list and check `status`. If unsupported, send nothing.
2. `POST /v1/api/webdl/createwebdownload`, form fields `link` (no redirect) and optional `password`.
   `data.webdownload_id` comes back, a whole number [live]. A file that TorBox has already is ready at once.
3. Poll `GET /v1/api/webdl/myitem?id=..&bypass_cache=true`. Show `progress` (0 to 1), `download_state`, `eta`.
   Ready when `download_present` is true. `error` holds a failure, and so can the state: `failed (..)`,
   `missing`, `expired`, `reported missing` [SDK].
   - `mylist?id=..` is deprecated [SDK], and answers from a cache: it said `downloading` with progress 0 for
     five minutes after adding, and also after the item was deleted [live].
   - An item that is not there is 404 with `"success": true`, `"error": "ITEM_NOT_FOUND"`, `"data": null` [live].
4. `GET /v1/api/webdl/requestdl?token=<key>&web_id=..&file_id=..` gives the URL in `data`. `file_id` is
   `files[].id`. Without one, `zip_link=true` is required and gives one archive of all files [SDK].
   An item that was `completed` with `download_present` true can go back to `processing` for a moment. Then
   this is 404 `DOWNLOAD_NOT_CACHED`: ask about the item again [live].
   **The key is in the URL**: never log it. The [SDK] text says the link opens for 3 hours, and in
   one sentence 1 hour; a started download may run on.
5. `POST /v1/api/webdl/controlwebdownload` with `{"webdl_id": 7, "operation": "delete"}` deletes the item [live].
```json
{"success": true, "error": null, "detail": "ok", "data": "https://cdn.example.test/f/abc123"}
```

## Errors
"Branch on error: it is the stable code. Show detail to people".
| Code (status) | App |
|---|---|
| `NO_AUTH`, `BAD_TOKEN` (401) | sign in again |
| `AUTH_ERROR`, `PLAN_RESTRICTED_FEATURE`, `UPGRADE_REQUIRED` (403) | show it |
| `UNSUPPORTED_SITE` (400), `TEMPORARILY_DISABLED`, `LINK_OFFLINE` (503) | next service |
| `DOWNLOAD_TOO_LARGE` (400) | next service |
| `MONTHLY_LIMIT`, `DOWNLOAD_LIMIT_REACHED`, `DAILY_BANDWIDTH_LIMIT_EXCEEDED` (429) | used up |
| `ACTIVE_LIMIT`, `COOLDOWN_LIMIT` (429) | wait |
| `RATE_LIMIT_EXCEEDED` (429) | wait `Retry-After` |
| `DOWNLOAD_NOT_CACHED` (404) | ask about the item again [live] |

So status 429 alone does not mean "retry soon".
```json
{"success": false, "error": "RATE_LIMIT_EXCEEDED", "detail": "60 per 1 hour", "data": null}
```

## Limits
- 300 a minute per API token; adding web downloads 60 an hour; device start 30 a minute per IP.
- **Too many requests sends:** 429, `RATE_LIMIT_EXCEEDED`, `Retry-After` (seconds),
  `X-RateLimit-Limit`, `-Remaining`, `-Reset`.
- **Every** answer has `Retry-After` and `X-RateLimit-*`, also one that succeeds [live]. So `Retry-After` alone does not
  say that there is a limit. It is the time until the window ends, in seconds. `X-RateLimit-Reset` is a Unix time
  with a fraction. Each endpoint counts by itself: 300 a minute, and 60 an hour for `createwebdownload`.
- Connections per file: not stated on any page read.
- IP: `requestdl` takes an optional `user_ip` [SDK]. No IP rule found. Leave it out.

## Checked with a real account (2027-01-02)
With `docker/premium_live/run`: the real plugin in the app's worker process, accounts, network (libcurl, through
a proxy) and engine, with releases of `jq` on GitHub, and a file of 0.6 MB on MediaFire that its author publishes.

| | Result |
|---|---|
| Account check | As noted. 0.3 to 5.4 s |
| Host list | As noted. 77 KB, 0.3 s |
| Adding a link | 3 to 7 s |
| A file of 2 MB that TorBox did not have | The plugin asked `mylist`, and waited five minutes for an old answer. Fixed: with `myitem` the file was there at the second question, 10 s later |
| The link, just after that | 404 `DOWNLOAD_NOT_CACHED`, which failed the download for good. Fixed, but the fix has only been tried with made-up answers |
| The link for a file that TorBox has | An `https` address on a host under `tb-cdn.io`. The plugin did not send `file_id`. Fixed, and the name and size are known now |
| After these fixes, a link to MediaFire | Found: the file was at TorBox at the second question, 10 s later, and `file_id` gave its name and size |
| The file host | A name such as `nexus-NUMBER.REGION.tb-cdn.io`. Two links had two numbers and two regions, so a network that allows only exact names cannot allow it |
| Wrong key | 401 `BAD_TOKEN`. The plugin says that the login is refused |
| Deleting | 200. A file that TorBox had was gone at the next question. One that it was still working on was there a little longer, and gone from the list half an hour later |

Not checked: the file itself, because this test's network does not allow its host, so neither ranges nor four
connections; the device flow, which needs a person; several files in one link; and every other error code.

## Terms
From the [API terms](https://torbox.app/policies/api-developer-terms) (July 31, 2026):
- "You may use the Developer Tools to build private tools, internal workflows, scripts, automations,
  integrations, notifications, download-management workflows, [...] that interact with your own
  Account or with Accounts whose owners have authorized the access."
- "You must not provide a public application, public bot, public integration, reseller service,
  managed service, commercial intermediary service, white-label service, bulk account service, or
  similar offering using the Developer Tools unless TorBox has expressly authorized that use in
  writing."
- "If you make an application or integration available to other users, you must maintain publicly
  available terms of service and a privacy policy that accurately describe your application, your data
  practices, your support practices, and any fees or restrictions that apply."

Account sharing, [terms](https://torbox.app/terms) (November 28, 2026): "You shall not sell, rent,
lease, transfer, sublicense, share, or provide access to your Account, API keys, access tokens,
Service capacity, or paid features except as expressly permitted by TorBox in writing."
Automation, [acceptable use](https://torbox.app/policies/acceptable-use): "conduct denial-of-service
attacks, brute-force attacks, credential stuffing, scraping, spam, or abusive automation;" (forbidden).

**Decision of the owner, 2027-01-02:** TorBox is a plugin like any other, no written permission is needed for it,
and it is in releases. TorBox has given no permission. The quotes above stay as they are.

## Open points for the owner
1. The terms also ask for published terms of service and a privacy policy. `docs/guide/privacy.md` says what the app
   sends. There are no terms of service.
2. Sign-in: recommend the device flow, with the API key as a second way.
3. Connection cap (recommend 4), and whether to delete items after downloading.

## Spec scenarios at risk
"Traffic used up": no account traffic figure, only the limit codes and per-host daily limits.
A queue of more than 60 new links an hour must wait. None is impossible.
