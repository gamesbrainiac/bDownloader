# Click'n'Load 2

Written from public descriptions and independent receivers and senders. No JDownloader source was
used. jdownloader.org could not be reached, and nothing was captured from a real JDownloader, so
"seen" below means "another implementation does this", not "JDownloader does this".

## Sources (facts only, no code copied)
- [P] [pyLoad receiver](https://github.com/pyload/pyload/blob/main/src/pyload/webui/app/blueprints/cnl_blueprint.py) (independent project; no licence header in the file)
- [C] [clicknload2text](https://github.com/drwilly/clicknload2text/blob/master/ClickNLoad2text.py) (licence file not checked)
- [R] [clicknload-relay](https://github.com/haizz94/clicknload-relay) (MIT)
- [A] [click-n-load-anywhere](https://github.com/cars10/click-n-load-anywhere) (MIT)
- [D] [cnl2-decrypt](https://github.com/Zazama/cnl2-decrypt) (no licence seen)
- [S] [Safari extension](https://github.com/traktuner/jdownloader2-safari-extension) (no open licence)
- [L] [WICG Local Network Access draft](https://github.com/WICG/local-network-access/blob/main/index.bs); [M] [MDN](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Local_network_access); [G] [Chrome guidance](https://github.com/GoogleChrome/modern-web-guidance/blob/main/skills/modern-web-guidance/guides/security/local-network-access.md)

## Server
Plain HTTP on port 9666; pages call `127.0.0.1:9666` or `localhost:9666` [A][P].

| Path | Method | Request | Answer seen |
|---|---|---|---|
| `/jdcheck.js` | GET | none | `jdownloader=true; var version='N';` as `text/javascript` [P][C][R]. N seen: 42707 [P], 17461 [C], 9.581 [R] |
| `/crossdomain.xml` | GET | none | Flash policy allowing domain `*` [P][C][R] |
| `/`, `/flash/` | GET | none | `JDownloader` ([C] serves `/`, [P] serves `/flash/`) |
| `/flash/add` | POST | plain links | `success` + CRLF [P]; failure `failed ...` with status 500 [P] |
| `/flash/addcrypted2` | POST | encrypted links | `success` [P][R] |
| `/flash/addcrypted` | POST | `crypted` holds a DLC container [P] | out of scope unless DLC is wanted |
| `/flash/checkSupportForUrl` | POST | `url` | `true` or `false` [P] |
| `/flashgot` | POST | `urls`, `package`, `autostart` | [P] only accepts its own Referer |

A sender counts a reply as success when the status is OK and the text does not start with `failed` [A].

## Fields (form encoded)
| Field | Used by | Meaning |
|---|---|---|
| `urls` | add | links, split on line breaks [C]; [P] also splits on spaces |
| `crypted` | addcrypted2 | base64 of the ciphertext [P][C] |
| `jk` | addcrypted2 | JavaScript source of a function `f` that returns the key [P][C][D] |
| `passwords` | both | archive passwords, optional [P][C] |
| `source` | both | free text or page address naming the sender [C] |
| `package` | both | package name; [P] falls back to `source`, then `referer` |

Form decoding turns `+` into a space. Put `+` back into `crypted` before base64 decoding [P].
Open: how several `passwords` are separated (expect line breaks), and what real pages put in `source`.

## Key, IV, cipher
- `jk` shape: `function f(){ return '<32 hex digits>';}` [D]. Receivers run it in a JavaScript
  engine [P][C]. bDownloader does not: it accepts one literal string only.
- The returned hex decodes to 16 key bytes [P]. AES-128-CBC. **The IV is the key** [P][C].
- [P] only: if the result is not UTF-8, it retries with the first 16 bytes of the data as IV.
- Ciphertext length is a multiple of 16 [P].
- Padding varies. [C] removes none and strips NUL bytes; [P] tries PKCS#7, ignores failure, and
  strips NULs. So: remove valid PKCS#7 padding, else trailing NULs.
- Plaintext: links separated by CRLF [C]; also accept bare LF [P].

## Worked example (made-up links, OpenSSL 3.0.13)
Key and IV: `31323334353637383930393837363534` (ASCII `1234567890987654`).
Plaintext: `https://files.test/a.zip` CRLF `https://files.test/b.zip` (50 bytes, NUL-filled to 64).

    K=31323334353637383930393837363534
    printf 'https://files.test/a.zip\r\nhttps://files.test/b.zip' > p; truncate -s 64 p
    openssl enc -aes-128-cbc -K $K -iv $K -nopad -in p | openssl base64 -A

`crypted` (zero padding):
`jPSg6j5KLMF3DzEiDbO5f8oVJWJnymgJUzqnqCIkeeiAN6IBFJDF1cTEYeM9BPuBc4/z/PaZ/e0ZWcDhs+4iuA==`

Same links with PKCS#7 padding:
`jPSg6j5KLMF3DzEiDbO5f8oVJWJnymgJUzqnqCIkeeiAN6IBFJDF1cTEYeM9BPuBrGAA3RCH0W94iLdf294sVw==`

Checked: both were decrypted with `openssl enc -d` and compared byte for byte with the input.
`jk` for both: `function f(){ return '31323334353637383930393837363534';}`

## Browsers
- `jdcheck.js` is loaded as a script, then the page reads `jdownloader` [P][C][A]. Links arrive
  by form post, `fetch` or XHR ([Haul PR](https://github.com/firsttris/haul/pull/1)).
- [R] answers `OPTIONS` with 200 and `Access-Control-Allow-Origin: *`. [P] sends
  `Access-Control-Allow-Origin: http://127.0.0.1:9666`, methods `OPTIONS, GET, POST`, max age 1800.
- Chromium asks the user before a public page may reach loopback (`loopback-network`) for fetch,
  subresources and subframes. Pages that are not HTTPS are refused [M][L][G]. [G] gives Chrome 145
  for the split permission names; 142 for the first prompt is from search summaries only.
- The draft counts all navigations, but says Chromium gates only iframe navigations today; a plain
  form post that opens a page is an open issue [L].
- Firefox and Safari: reports conflict ([G] says unsupported). [S] reports that Safari blocks
  `https` pages from `http://127.0.0.1` as mixed content. Open.
- The older Private Network Access header `Access-Control-Allow-Private-Network` is deprecated and
  was never enforced [G]. No server header replaces the user's permission [L].
- Requests from a loopback page are not checked [L]. A container test whose page is on
  `127.0.0.1` therefore does not test what public sites meet.

Seen in Chromium 161, the one in `scripts/website-test`. `--ip-address-space-overrides` made it treat the
test page as one on the internet:
- It sends no private network header in a preflight, or any preflight for a plain form `fetch`. Once the
  user allows it, the request just comes. We still answer the old header, for older browsers.
- `fetch` names the page in `Origin`. A form that an `https` page posts has `Origin: null` and no `Referer`, so the
  page cannot be named: the user sees "unknown page", and the links of each such request get packages of their own.
- Without the user's permission `fetch`, scripts and forms in a frame are blocked. A form that opens a
  page or a window is not.

`docker/click_n_load/check` repeats the second. The others were seen once, with a server that printed the requests.

## Host check
[P] accepts only `Host` `localhost:9666`, `127.0.0.1:9666` or `[::1]:9666`, plus a loopback client.

## Spec scenarios
"Our rule" marks behaviour bDownloader chooses; its status says how far sources support it.

| Scenario | Status | Basis, or what to capture |
|---|---|---|
| Page looks for the app | confirmed | [P][C][R] |
| Plain links | confirmed | `urls` field [P][C] |
| Encrypted links | confirmed | [P][C][D]; example above |
| Package name and password | likely | names from [P][C]. Capture the POST body of two real pages that send a name and two passwords; note JDownloader's package name and password list |
| Key function with logic | open | Save the `jk` value from 10 or more real pages (DevTools, Network, form data); count those that are not one literal |
| Wrong key | likely | our rule; [P] also answers an error. Capture JDownloader's reply for the example with one key digit changed |
| Request that is too large | open | our limit. Record the largest real POST body; post 11 MiB to JDownloader and note the reply |
| Request from another device | likely | our rule, loopback only, as [S] and [P] |
| Foreign host name | likely | as [P]. Compare `curl -H 'Host: evil.test'` against JDownloader |
| Automatic start does not apply | open | Which value names the page? Capture `source`, `Origin`, `Referer` from real pages; `Origin` may be `null` |
| Port is taken | likely | port 9666 is fixed; [S] reports the conflict the same way |
| Turned off | likely | our rule; nothing to capture |

## Where the design differs from the sources
- It lists three paths. Receivers also serve `/crossdomain.xml`, `/flash/`, `checkSupportForUrl`
  and `OPTIONS`. Pages may probe these, so add at least the first, second and `OPTIONS`.
- "Pages made for JDownloader work without changes" depends on the browser (see Browsers). The
  same limits apply to JDownloader.
- Running no JavaScript is stricter than [P] and [C]; pages with computed keys will be refused.
- `localhost` may resolve to `::1`; listening on `127.0.0.1` only relies on the browser falling back.
