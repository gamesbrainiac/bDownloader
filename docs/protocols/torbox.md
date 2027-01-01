# TorBox

Task P4AP-102. Official pages read on 2027-01-01 (no account, no API calls): API docs
[errors](https://api-docs.torbox.app/docs/errors), [rate limits](https://api-docs.torbox.app/docs/rate-limits),
[authentication](https://api-docs.torbox.app/docs/authentication),
[web downloads](https://api-docs.torbox.app/docs/web-downloads); TorBox's official SDK
[`@torbox/torbox-api` 9.4.2026122503](https://www.npmjs.com/package/@torbox/torbox-api/v/9.4.2026122503)
(**[SDK]**, field names). `support.torbox.app` is not allowed here and was not read. Examples are made up.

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
It also returns the e-mail address: do not store or log it.

## Supported hosts
`GET /v1/api/webdl/hosters` [SDK] (key optional, needed for true usage): `name`, `domains`, `regex`,
`status`, `note`, `per_link_size_limit`, `daily_link_limit`/`_used`,
`daily_bandwidth_limit`/`_used` (0 means unlimited).
```json
{"success": true, "error": null, "detail": "ok",
 "data": [{"name": "Bighost", "domains": ["bighost.test"], "status": true,
           "daily_link_limit": 10, "daily_link_used": 2}]}
```

## Link to direct link
1. Match the host list and check `status`. If unsupported, send nothing.
2. `POST /v1/api/webdl/createwebdownload`, form fields `link` (no redirect) and optional `password`.
   `data.webdownload_id` comes back [SDK].
3. Poll `GET /v1/api/webdl/mylist?id=..`. Show `progress` (0 to 1), `download_state`, `eta`.
   Ready when `download_present` is true [SDK field; the exact rule is not documented]. `error`
   holds a failure.
4. `GET /v1/api/webdl/requestdl?token=<key>&web_id=..&file_id=..` gives the URL in `data`.
   **The key is in the URL**: never log it. The [SDK] text says the link opens for 3 hours, and in
   one sentence 1 hour; a started download may run on.
5. `POST /v1/api/webdl/controlwebdownload` can delete the item.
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

So status 429 alone does not mean "retry soon".
```json
{"success": false, "error": "RATE_LIMIT_EXCEEDED", "detail": "60 per 1 hour", "data": null}
```

## Limits
- 300 a minute per API token; adding web downloads 60 an hour; device start 30 a minute per IP.
- **Too many requests sends:** 429, `RATE_LIMIT_EXCEEDED`, `Retry-After` (seconds),
  `X-RateLimit-Limit`, `-Remaining`, `-Reset`.
- Connections per file: not stated on any page read.
- IP: `requestdl` takes an optional `user_ip` [SDK]. No IP rule found. Leave it out.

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

## Open points for the owner
1. **Blocker for release:** bDownloader is a public application. Ask TorBox for written permission,
   and publish terms of service and a privacy policy.
2. Sign-in: recommend the device flow, with the API key as a second way.
3. Connection cap (recommend 4), and whether to delete items after downloading.

## Spec scenarios at risk
"Traffic used up": no account traffic figure, only the limit codes and per-host daily limits.
A queue of more than 60 new links an hour must wait. None is impossible.
