# Design

## Flow
Text, Click'n'Load and the watch folder all produce a list of candidates. Each goes through the same steps: clean up, remove duplicates, match to a plugin, check online, group, and wait in the grabber until the user starts it.

`bd.grabber` is pure. Checks run through the `Transfer` service with the reason `UserLink`.

## Click'n'Load
A small server on `127.0.0.1:9666`. It never listens on other addresses.

The protocol comes from public descriptions and observation, and is recorded in `docs/protocols/click-n-load.md` by task 1.2 before any code is written. What we expect:
- `GET /jdcheck.js` lets a page see that an app is running
- `POST /flash/add` has plain links
- `POST /flash/addcrypted2` has `crypted` (AES-128-CBC, base64) and `jk`, a JavaScript function that returns the key as hex

We do not run `jk`. We accept only a function that returns one literal string, which is the usual form, and refuse others with a clear message.

**Security.** Any web page can send requests to this port. So links only ever go to the grabber and wait for the user, the page is named, request size is limited, and the `Host` header must be local, which stops DNS rebinding. Pages can learn that the app is running. That is part of the protocol, so the user can turn Click'n'Load off.

Links from a page are always `Source.Page`, never `.User`, also when the request names no sender. The page is
taken from the request's `Origin`, then `Referer`, which the browser sets; the form's `source` is text that the page
chose, so it is only shown, marked as the page's own words. Without either header the page is "unknown page". The
grabber keeps the links of each page in packages of their own, so that a page cannot put links into a package that
the user starts.

## Watch folder
Reads `.crawljob` files in both forms, properties and JSON. A file is read after its size has been stable for 2 seconds, then moved to `added/`. Fields we do not support are listed for the user, not ignored silently.

## Clipboard
Off by default, because a clipboard can hold passwords. When on, text is searched for links in memory and everything else is forgotten at once.

## From the protocol notes
- Click'n'Load also answers `OPTIONS`, `/crossdomain.xml` and `/flash/`, which pages may probe.
- Browsers can ask the user before a public page reaches this device. We cannot change that, and a test page on `127.0.0.1` does not show it.
- `autoConfirm` in a job only moves links to the download list. `autoStart` also starts them.

## Test layers
All three are acceptance tests. Click'n'Load also has a container test with a real browser.
