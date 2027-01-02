<!-- Made by tools/sdk-reference.mjs from the doc comments in pkg/plugin. Do not edit. -->

# Plugin SDK reference

Every item is in the namespace `bd.plugin`, so write `bd.plugin.Manifest` for `Manifest`.

- [The manifest](#the-manifest): [`Manifest`](#manifest), [`SignInWay`](#signinway), [`SignInField`](#signinfield), [`Plugin`](#plugin)
- [Tasks and calls](#tasks-and-calls): [`Call`](#call), [`Call.has`](#callhas), [`Task`](#task), [`Event`](#event)
- [Steps](#steps): [`Step`](#step), [`STEP_SECONDS`](#step_seconds), [`STEP_LIMIT`](#step_limit)
- [Requests and answers](#requests-and-answers): [`Request`](#request), [`Body`](#body), [`Field`](#field), [`text`](#text), [`Answer`](#answer), [`Answer.header`](#answerheader), [`Header`](#header), [`REQUEST_LIMIT`](#request_limit), [`SIGN_IN_REQUEST_LIMIT`](#sign_in_request_limit), [`BODY_LIMIT`](#body_limit)
- [Secrets](#secrets): [`Value`](#value), [`secret`](#secret), [`bearer`](#bearer), [`Keep`](#keep), [`SHORTEST_SECRET`](#shortest_secret)
- [Waits and captchas](#waits-and-captchas): [`CaptchaKind`](#captchakind)
- [Accounts](#accounts): [`AccountInfo`](#accountinfo)
- [Results](#results): [`File`](#file), [`FoundLink`](#foundlink), [`LINKS_LIMIT`](#links_limit), [`Reason`](#reason)
- [Testing](#testing): [`test_play`](#test_play), [`play`](#play), [`Job`](#job), [`Secret`](#secret-1), [`Script`](#script), [`Cookies`](#cookies), [`Cookies.new`](#cookiesnew), [`Scripted`](#scripted), [`reply`](#reply), [`reply_redirect`](#reply_redirect), [`Response`](#response), [`UserDoes`](#userdoes), [`Played`](#played), [`Played.secret`](#playedsecret), [`Outcome`](#outcome), [`Download`](#download), [`Fault`](#fault), [`Sent`](#sent), [`Sent.header`](#sentheader), [`ScriptError`](#scripterror), [`ScriptError.message`](#scripterrormessage)
- [The plugin file](#the-plugin-file): [`file_sdk`](#file_sdk), [`file_manifest`](#file_manifest), [`file_step`](#file_step), [`SDK_VERSION`](#sdk_version), [`SdkVersion`](#sdkversion), [`BAD_CALL`](#bad_call), [`NO_ROOM`](#no_room)

## The manifest

A plugin is a package with a constant `MANIFEST` and a function `step`. The manifest says which links the plugin takes and which hosts it may reach.

### Manifest

```blood
pub struct Manifest
```

What the app must know of a plugin before it runs any of its code. It is a constant, so the
compiler works it out and a plugin cannot do anything here.

Fields:

- **`id`** `str` — The package's name without `bd.plugins.`.
- **`name`** `str` — The name to show.
- **`links`** `Vec<str>` (optional, default `[]`) — The hosts whose links it takes, with their subdomains. Empty for a service that takes links to
  other hosts, which it lists itself when asked to [`Task.ListHosts`](#task).
- **`hosts`** `Vec<str>` — The hosts that its requests may go to, as `host` or `host:port`. Subdomains are not included: name
  `img.example.com` too if the pictures are there. The host of the user's own link is always allowed.
  Secrets and cookies go to these hosts only.
- **`sign_in`** `Vec<`[`SignInWay`](#signinway)`>` (optional, default `[]`) — The ways to sign in, the best one first. Empty if it has no accounts.
- **`plain_http`** `bool` (optional, default `false`) — Lets secrets go over `http`. Only for the fake host in tests.

### SignInWay

```blood
pub enum SignInWay
```

How a user signs in to an account. See [`Manifest.sign_in`](#manifest).

Variants:

- **`Form`** `{ fields: Vec<`[`SignInField`](#signinfield)`> }` — The user types these. Each becomes a secret with the field's name.
- **`Code`** — The user enters a code on the service's page. The plugin gets no secrets at first, and shows
  the code with [`Step.ShowCode`](#step).

### SignInField

```blood
pub struct SignInField
```

One thing that the user types to sign in.

Fields:

- **`secret`** `str` — The secret's name, such as `password`.
- **`label`** `str` — What the app writes next to the field, such as `Password`.
- **`hidden`** `bool` (optional, default `true`) — Whether the value is hidden while the user types, and taken out of what the plugin gets. Turn it
  off only for a user name.

### Plugin

```blood
pub struct Plugin
```

An entry of the registry. A function that needs any access cannot be stored in `step`, so the
compiler refuses such a plugin.

Fields:

- **`manifest`** [`Manifest`](#manifest) — The plugin's constant `MANIFEST`.
- **`step`** `fn(`[`Call`](#call)`) -> `[`Step`](#step) — The plugin's function `step`.

## Tasks and calls

The app calls `step` with a [`Call`](#call): what to do, and what happened last. The plugin keeps nothing between calls.

### Call

```blood
pub struct Call
```

What a plugin is asked, with all that it may know.

Fields:

- **`task`** [`Task`](#task) — The same for the whole run.
- **`event`** [`Event`](#event) — What happened since the last step.
- **`then`** `str` (optional, default `""`) — The `then` of the last step, and empty at the start.
- **`secrets`** `Vec<str>` (optional, default `[]`) — The names of the secrets that there are. Empty means that no account is used.

### Call.has

```blood
pub fn Call.has(call: Call, secret: str) -> bool
```

Whether there is a secret with this name.

Types: [`Call`](#call)

### Task

```blood
pub enum Task
```

What the plugin is to do. It is the same on every call of a run.

Variants:

- **`Download`** `{ url: str }` — Find the file behind this link. Ends in `Ready`, or in `Links` if there are several files. It also runs again when a file's link has
  expired, so never return an old one.
- **`SignIn`** — Turn what the user typed, or a code, into secrets that work. Ends in `Account`. It also runs
  when a session has ended: then the kept secrets are there, and the plugin must use them and
  not show a code.
- **`CheckAccount`** — See whether the account works. Ends in `Account`.
- **`ListHosts`** — For a service: list the hosts that it can download from now. Ends in `Hosts`.

### Event

```blood
pub enum Event
```

Why `step` is called: the start, or the end of what the last step asked for.

Variants:

- **`Start`** — The first call of a run.
- **`Answered`** `{ answer: `[`Answer`](#answer)` }` — The answer to `Ask`.
- **`Waited`** — The time of `Wait`, `NotReady` or `ShowCode` is over.
- **`Typed`** `{ text: str }` — The user's answer to a captcha.
- **`Clicked`** `{ x: u64, y: u64 }` — Where the user clicked, in the picture's own pixels from its top left corner.
- **`CaptchaExpired`** — The captcha is no longer valid, and the user wants another. Show a new one, with `wrong: false`. If the
  site gives one only with a new page or another wait, start over as for `Start`.

## Steps

`step` returns a [`Step`](#step), which says what the app does next.

### Step

```blood
pub enum Step
```

What to do next. The steps with `then` go on: the next call has the same `then`. The others end
the run.

Variants:

- **`Ask`** `{ request: `[`Request`](#request)`, then: str }` — Make a request. At most 50 for one link.
- **`Wait`** `{ seconds: u64, then: str }` — The site makes this user wait, for 3600 seconds at most. For a longer wait, fail with `Limit`.
- **`NotReady`** `{ percent: Option<u64>, seconds: u64, then: str }` — A service is still fetching the file. The app shows `percent` and comes back after `seconds` or
  later: it waits longer each time, so that 50 requests are enough for some hours.
- **`ShowCode`** `{ page: str, code: str, seconds: u64, then: str }` — Show a code that the user enters on this page, which must be `https` on a host of the
  manifest. The app shows the code until the run ends, and comes back after `seconds`, which is
  at most 60. To look again later, use `Wait`. Return this once only.
- **`Captcha`** `{ picture: `[`Request`](#request)`, kind: `[`CaptchaKind`](#captchakind)`, wrong: bool, seconds: Option<u64>, then: str }` — Show a captcha. The app gets the picture, which counts as a request. `wrong` says that the
  user's last answer was wrong. `seconds` is how long the captcha is valid from now on, if that is known.
  Take off the time that the user has already waited, if the site counts that too.
- **`Ready`** `{ file: `[`File`](#file)` }` — The end of `Download`.
- **`Links`** `{ links: Vec<`[`FoundLink`](#foundlink)`> }` — The end of `Download` if the link is not one file but up to 500. The app puts them in the link
  grabber in its place. Each is then treated as a link from a web page, with a plugin of its own if
  there is one.
- **`Account`** `{ account: `[`AccountInfo`](#accountinfo)` }` — The end of `SignIn` and `CheckAccount`.
- **`Hosts`** `{ hosts: Vec<str> }` — The end of `ListHosts`. Leave out hosts that are down.
- **`Failed`** `{ reason: `[`Reason`](#reason)` }` — There is no file or account, and `reason` says why. It ends any task.

### STEP_SECONDS

```blood
pub const STEP_SECONDS: u64 = 5
```

How long a plugin may take for one step.

### STEP_LIMIT

```blood
pub const STEP_LIMIT: u64 = 262_144
```

The longest step that the app reads, in bytes of JSON. Steps are small; a plugin never sends a page back.

## Requests and answers

A plugin does not use the network itself. It returns [`Step.Ask`](#step) with a [`Request`](#request), and gets an [`Answer`](#answer) with the next call.

### Request

```blood
pub struct Request
```

A request: GET without a body, and POST with one.

Fields:

- **`url`** `str` — The address, with its scheme, such as `https://api.test/file`.
- **`query`** `Vec<`[`Field`](#field)`>` (optional, default `[]`) — Added to the URL. Values are encoded for you.
- **`headers`** `Vec<`[`Field`](#field)`>` (optional, default `[]`) — Only `Accept`, `Authorization`, `Origin`, `Referer`, and names that start with `X-`.
- **`body`** [`Body`](#body) (optional, default `.None`) — What is sent. Without a body the request is a GET, and otherwise a POST.
- **`follow`** `bool` (optional, default `true`) — Turn this off to see a redirect instead of following it, such as after a login.
- **`keep`** `Vec<`[`Keep`](#keep)`>` (optional, default `[]`) — Secrets in the answer. Only in `SignIn`.

### Body

```blood
pub enum Body
```

What a request sends.

Variants:

- **`None`** — Nothing: a GET.
- **`Form`** `{ fields: Vec<`[`Field`](#field)`> }` — `application/x-www-form-urlencoded`.
- **`Json`** `{ fields: Vec<`[`Field`](#field)`> }` — A JSON object whose values are strings.

### Field

```blood
pub struct Field
```

One name and value in the query, the headers or the body of a [`Request`](#request). Make one with [`text`](#text),
[`secret`](#secret) or [`bearer`](#bearer).

Fields:

- **`name`** `str` — The name of the query parameter, header or body field.
- **`value`** [`Value`](#value) — Plain text, or the name of a secret.

### text

```blood
pub fn text(name: str, value: str) -> Field
```

A field with plain text.

Types: [`Field`](#field)

### Answer

```blood
pub struct Answer
```

A server's answer. Any status can come here, such as 404 or 429.

The app has taken out cookies, and has put `(secret)` in the place of every secret that it knows.

Fields:

- **`status`** `u16` — The HTTP status, such as 200.
- **`url`** `str` — The address that answered, after redirects. Resolve a page's links against it.
- **`headers`** `Vec<`[`Header`](#header)`>` (optional, default `[]`) — The headers of the answer, without cookies. Find one with [`Answer.header`](#answerheader).
- **`body`** `str` (optional, default `""`) — The body as text. What is not UTF-8 is replaced.

### Answer.header

```blood
pub fn Answer.header(answer: Answer, name: str) -> Option<str>
```

The first header with this name, in any letter case.

Types: [`Answer`](#answer)

### Header

```blood
pub struct Header
```

A header of an answer.

Fields:

- **`name`** `str` — The header's name, in any letter case.
- **`value`** `str` — The header's value.

### REQUEST_LIMIT

```blood
pub const REQUEST_LIMIT: u64 = 50
```

The most requests for one link, with redirects and pictures.

### SIGN_IN_REQUEST_LIMIT

```blood
pub const SIGN_IN_REQUEST_LIMIT: u64 = 400
```

The same for signing in, where the app asks every few seconds whether the user has entered a code.

### BODY_LIMIT

```blood
pub const BODY_LIMIT: u64 = 2_097_152
```

The longest body that a plugin gets. Read at most one byte more than this.

## Secrets

A plugin names a secret, such as a password or a token, and never sees its value.

### Value

```blood
pub enum Value
```

A value, or the name of a secret. The app puts the secret in when it sends the request, and only
sends it to a host of the manifest.

Variants:

- **`Text`** `{ text: str }` — The text itself.
- **`Secret`** `{ name: str, before: str }` — `before` is put in front of the secret, such as `Bearer `.

### secret

```blood
pub fn secret(name: str, secret: str) -> Field
```

A field that holds the secret with the name `secret`.

Types: [`Field`](#field)

### bearer

```blood
pub fn bearer(secret: str) -> Field
```

The header `Authorization: Bearer` with this secret.

Types: [`Field`](#field)

### Keep

```blood
pub struct Keep
```

Takes a secret out of a JSON answer, such as a token. The app stores it under the name `secret`
and the plugin gets `(secret)` in its place. Name every secret that an answer can have. Nothing
happens if the answer does not have it.

Fields:

- **`path`** `str` — The keys on the way to it, such as `data.access_token`.
- **`secret`** `str` — The name to store the value under.

### SHORTEST_SECRET

```blood
pub const SHORTEST_SECRET: u64 = 3
```

The shortest hidden secret, in bytes. A shorter one cannot be told from ordinary text, so a run with one
does not start.

A longer one is taken out of answers wherever it stands, also inside a word. So a user's password such as
`name` can take away the words that a plugin looks for. Then report `OutOfDate`, as for any missing part.

It is found as it is, in HTML (`&amp;`, `&#38;`, `&#x26;`), in an address or a form (`%26`, and `+` for a
space), in JSON and scripts (`\u0026`, `\"`), and as base64 of the secret alone. It is not found in two of
these at once, in other forms, in base64 together with other text, or if the page changes or shortens it.

## Waits and captchas

To make the user wait, return [`Step.Wait`](#step) or, while a service fetches a file, [`Step.NotReady`](#step). To ask the user something, return [`Step.Captcha`](#step). The next call has the [`Event`](#event) that ended it.

### CaptchaKind

```blood
pub enum CaptchaKind
```

How the user solves a captcha.

Variants:

- **`Text`** — The user types what the picture shows. The answer is [`Event.Typed`](#event).
- **`Click`** — The user clicks a place in the picture. The answer is [`Event.Clicked`](#event).

## Accounts

A plugin with accounts lists its [`SignInWay`](#signinway)s in the manifest, and handles [`Task.SignIn`](#task) and [`Task.CheckAccount`](#task). [`Step.ShowCode`](#step) is for sign-in with a code.

### AccountInfo

```blood
pub struct AccountInfo
```

What the service says of an account.

Fields:

- **`premium`** `bool` — Whether the account is paid for now.
- **`kind`** `str` — What the service calls it, such as `Pro`.
- **`until`** `Option<i64>` (optional, default `.None`) — When it ends, in seconds since 1970.
- **`traffic_left`** `Option<u64>` (optional, default `.None`) — In bytes, if the service says.

## Results

A run ends with [`Step.Ready`](#step), [`Step.Links`](#step), [`Step.Account`](#step), [`Step.Hosts`](#step) or [`Step.Failed`](#step).

### File

```blood
pub struct File
```

The file, as a link that works now.

Fields:

- **`request`** [`Request`](#request) — A request without a body. It may go to any host. Secrets and headers are only allowed for a
  host of the manifest, and are not sent on if that host redirects to another.
- **`name`** `Option<str>` (optional, default `.None`) — The file's name, if the site says it. Without it, the app names the file after the user's link.
- **`size`** `Option<u64>` (optional, default `.None`) — In bytes, if the site says. 0 counts as not said. It may be rounded: the app shows it until the download
  starts, and then takes the size that the file's server gives.
- **`connections`** `Option<u64>` (optional, default `.None`) — The most connections that the site allows for this file.

### FoundLink

```blood
pub struct FoundLink
```

A link to one file, which must work without the account's secrets.

Fields:

- **`url`** `str` — The address of the link.
- **`name`** `Option<str>` (optional, default `.None`) — The file's name, if the site says it.
- **`size`** `Option<u64>` (optional, default `.None`) — In bytes, if the site says. 0 counts as not said.

### LINKS_LIMIT

```blood
pub const LINKS_LIMIT: u64 = 500
```

The most links that a plugin can find in one.

### Reason

```blood
pub enum Reason
```

Why there is no file or no account, chosen by what the app does then. A `message` is the
service's own text, for the user.

Variants:

- **`Gone`** — The file does not exist, or may not be shared. The link fails.
- **`NeedAccount`** — The site gives this file only to paying users.
- **`WrongLogin`** `{ message: str }` — The user name, password, key or code was refused. The user must act.
- **`SessionEnded`** — The session or token is no longer valid. The app signs in again once and starts over.
- **`AccountExpired`** — The account is no longer premium.
- **`TrafficUsedUp`** `{ seconds: Option<u64> }` — The account's traffic is used up. The app tries the next account or service.
- **`Limit`** `{ seconds: Option<u64> }` — This user may not download from the host for now. Its other downloads wait too.
- **`TooManyRequests`** `{ seconds: Option<u64> }` — The app asked too often. It sends nothing until the time has passed, or chooses a time itself.
- **`NotSupported`** `{ message: str }` — The service cannot get files from this host now, or never could. The app tries the next one.
- **`TryLater`** `{ message: str }` — A failure that may pass. The app tries again later.
- **`CaptchaNotSupported`** — A captcha that is not a picture.
- **`OutOfDate`** `{ missing: str }` — The page does not have what the plugin expects. `missing` says what, for the log.
- **`Refused`** `{ message: str }` — Anything else that the service refuses, such as a locked account.

## Testing

[`test_play`](#test_play) runs a plugin in a test against a [`Script`](#script) of requests and answers, without a network, a clock or a user. It returns what happened, as [`Played`](#played). If the plugin does something else than the script says, the test fails and shows what. [`play`](#play) is the same and gives the [`ScriptError`](#scripterror) instead.

### test_play

```blood
pub fn test_play(plugin: Plugin, move job: Job, script: Script) -> Played needs { test.Asserts } fails { ScriptError }
```

[`play`](#play) for a `test` block. If the run does not go as the script says, the test fails and shows why, with
[`ScriptError.message`](#scripterrormessage). With `play` alone, `blood test` names only the type of the error. A `test` block
has `std.test.Asserts`, so there is nothing to provide.

Types: [`Plugin`](#plugin), [`Job`](#job), [`Script`](#script), [`Played`](#played), [`ScriptError`](#scripterror)

### play

```blood
pub fn play(plugin: Plugin, move job: Job, script: Script) -> Played fails { ScriptError }
```

Runs the plugin's function here. Each call and step is also written and read as JSON.

Types: [`Plugin`](#plugin), [`Job`](#job), [`Script`](#script), [`Played`](#played), [`ScriptError`](#scripterror)

### Job

```blood
pub struct Job
```

What to run a plugin for.

Fields:

- **`task`** [`Task`](#task) — What the plugin is to do.
- **`link`** `u64` (optional, default `0`) — The link's number at the gate. Only for `Download`.
- **`account`** `str` (optional, default `""`) — The account's name at the gate, which is not shown to the plugin. Empty to use none.
- **`secrets`** `Vec<`[`Secret`](#secret-1)`>` (optional, default `[]`) — The account's secrets. The plugin gets only their names.

### Secret

```blood
pub struct Secret
```

A value that the plugin names but never sees, such as a password or a token.

Fields:

- **`name`** `str` — The name that a [`Request`](#request) uses for it.
- **`value`** `Redacted<str>` — The secret itself. It is not shown when printed.
- **`hidden`** `bool` (optional, default `true`) — Whether to take it out of answers. Off for a user name.

### Script

```blood
pub struct Script
```

What the plugin meets. Everything must happen in this order, and all of it.

Fields:

- **`replies`** `Vec<`[`Scripted`](#scripted)`>` (optional, default `[]`) — The requests that the plugin must make, in order, each with its answer.
- **`user`** `Vec<`[`UserDoes`](#userdoes)`>` (optional, default `[]`) — What the user does with each captcha.
- **`private`** `Vec<str>` (optional, default `[]`) — Values in the replies that the plugin must never see, such as the tokens of a sign-in. The
  job's secrets and those that the plugin has the app keep are always checked.
- **`cookies`** [`Cookies`](#cookies) (optional, default `Cookies.new()`) — The cookies at the start, such as those that a sign-in left in [`Played`](#played).

### Cookies

```blood
pub struct Cookies
```

The cookies of one account, or of one link without an account. They are kept in memory only. In a test, give
those of [`Played`](#played) to the next [`Script`](#script) to go on where the last run ended.

A plugin never sees them. They go only to the hosts of its manifest, and only over `https` unless the
manifest allows `http`.

### Cookies.new

```blood
pub fn Cookies.new() -> Cookies
```

No cookies.

Types: [`Cookies`](#cookies)

### Scripted

```blood
pub struct Scripted
```

One request and its answer.

Fields:

- **`request`** `str` — As it is sent, with the secrets in it: `GET https://api.test/file?id=1`.
- **`response`** [`Response`](#response) — What the request gets.

### reply

```blood
pub fn reply(request: str, status: u16, body: str) -> Scripted
```

A scripted request that gets this text.

Types: [`Scripted`](#scripted)

### reply_redirect

```blood
pub fn reply_redirect(request: str, to: str) -> Scripted
```

A scripted request that is sent somewhere else, with status 302. The run follows it as the app does: a host that
is not in the manifest is not followed, and the plugin gets the answer with its `Location`.

Types: [`Scripted`](#scripted)

### Response

```blood
pub struct Response
```

A server's answer, as it came.

Fields:

- **`status`** `u16` — The HTTP status.
- **`headers`** `Vec<`[`Header`](#header)`>` (optional, default `[]`) — The headers, with their cookies.
- **`body`** `Vec<u8>` (optional, default `[]`) — The body, as bytes.

### UserDoes

```blood
pub enum UserDoes
```

What the user of a [`Script`](#script) does with one captcha.

Variants:

- **`Types`** `{ text: str }` — Types this answer, to a captcha of [`CaptchaKind.Text`](#captchakind).
- **`Clicks`** `{ x: u64, y: u64 }` — Clicks here, on a captcha of [`CaptchaKind.Click`](#captchakind).
- **`TooLate`** — Nothing, until the captcha is no longer valid.

### Played

```blood
pub struct Played
```

What happened, for the test to check.

Fields:

- **`outcome`** [`Outcome`](#outcome) — How the run ended. `"${played.outcome}"` is it as text.
- **`sent`** `Vec<`[`Sent`](#sent)`>` — The requests that the plugin made, in order.
- **`shown`** `Vec<str>` — What the user saw while nothing else happened, in order: `wait 30`, `not ready 40% 10`,
  `code AB-12 https://example.test/device 5`, `captcha text`, `captcha click`.
- **`secrets`** `Vec<`[`Secret`](#secret-1)`>` — The secrets at the end, such as new ones after `SignIn`.
- **`cookies`** [`Cookies`](#cookies) — The cookies at the end.

### Played.secret

```blood
pub fn Played.secret(played: Played, name: str) -> Option<str>
```

The value of a secret at the end, for a comparison in a test.

Types: [`Played`](#played)

### Outcome

```blood
pub enum Outcome
```

How a run ended.

Variants:

- **`Ready`** `{ download: `[`Download`](#download)` }` — The file of a `Download`.
- **`Links`** `{ links: Vec<`[`FoundLink`](#foundlink)`> }` — For the link grabber, as links that a web page gave. There is at least one.
- **`Account`** `{ account: `[`AccountInfo`](#accountinfo)` }` — What the service says of the account, after `SignIn` or `CheckAccount`.
- **`Hosts`** `{ hosts: Vec<str> }` — Each is a host name that could be read, in lower case.
- **`Failed`** `{ reason: `[`Reason`](#reason)` }` — The plugin's reason. Its texts have no secrets and no control characters.
- **`CaptchaWrong`** — The user gave the wrong answer too often.
- **`Unreachable`** — A server did not answer. This says nothing about the link or the account.
- **`Broken`** `{ fault: `[`Fault`](#fault)` }` — Show `plugin error`, except for [`Fault.NotSecure`](#fault). What happened is for the log.

### Download

```blood
pub struct Download
```

Where the file is. The URL may be good for only a short time, so do not save it.

Fields:

- **`url`** `Redacted<str>` — The address of the file. It is not shown when printed.
- **`headers`** `Redacted<Vec<`[`Header`](#header)`>>` — For the host of `url` only. Leave them out after a redirect to another host.
- **`private`** `bool` — Whether the URL or a header holds a secret. Then ask the gate with `Account` as the reason. If not,
  tell the gate about the URL with `add_page_link`, and ask with `UserLink`.
- **`name`** `Option<str>` — The site's suggestion. Make it a safe file name before use.
- **`size`** `Option<u64>` — The size in bytes, if the site said one above 0.
- **`connections`** `Option<u64>` — The most connections for this file, if the site said.

### Fault

```blood
pub enum Fault
```

Why the app stopped a run: the plugin broke a rule, or its process failed.

Variants:

- **`NotAllowed`** `{ host: str }` — A request to a host that the plugin may not use, or not with a secret.
- **`NotSecure`** — A server redirected from `https` to `http`. This is the site's doing, so show that the connection is
  not secure enough.
- **`TooManyRequests`** — More requests than [`REQUEST_LIMIT`](#request_limit), or [`SIGN_IN_REQUEST_LIMIT`](#sign_in_request_limit) when signing in.
- **`TooManySteps`** — So many steps that the plugin seems to go on for ever.
- **`BadStep`** `{ why: str }` — A step that makes no sense, such as an account at the end of a download.
- **`SecretTooShort`** `{ name: str }` — A secret of less than [`SHORTEST_SECRET`](#shortest_secret) characters, which could not be hidden from the plugin. The
  user has to choose a longer one.
- **`AnswerTooLong`** — The answer is longer than a plugin may get.
- **`NoAnswer`** — No step within 5 seconds.
- **`Crashed`** — The plugin's process ended.
- **`BadMessage`** — The plugin's process sent something that is not a step.
- **`NotStarted`** — The plugin's process could not be started.
- **`Cancelled`** — The app stopped waiting for the step.
- **`WrongTurn`** — The app called a function of `Run` that does not fit what the run waits for.

### Sent

```blood
pub struct Sent
```

One request that the plugin made, as it was sent.

Fields:

- **`request`** `str` — As in [`Scripted`](#scripted).
- **`headers`** `Vec<`[`Header`](#header)`>` — All its headers, with secrets and cookies filled in.
- **`body`** `str` — The body, with secrets filled in. Empty for a GET.

### Sent.header

```blood
pub fn Sent.header(sent: Sent, name: str) -> Option<str>
```

The header that was sent with this name.

Types: [`Sent`](#sent)

### ScriptError

```blood
pub enum ScriptError
```

Why [`play`](#play) failed: the plugin did not do what the [`Script`](#script) says.

Variants:

- **`Unexpected`** `{ got: str, want: str }` — The plugin made another request than the script says, or one more.
- **`Unused`** `{ what: str, ended: str }` — The run ended before this was used. `ended` is its [`Outcome`](#outcome), which often says why: with
  [`Fault.NotAllowed`](#fault), a host is missing in the manifest.
- **`NoUserAnswer`** — The plugin showed a captcha, but the script has no fitting answer.
- **`SecretSeen`** `{ call: u64 }` — The plugin got a secret's value. Use [`Keep`](#keep) for a secret in an answer.

### ScriptError.message

```blood
pub fn ScriptError.message(error: ScriptError) -> str
```

What happened, in words for the author of a plugin: for [`ScriptError.Unexpected`](#scripterror), the request that the
plugin made and the one that the script has next. [`test_play`](#test_play) shows it.

Types: [`ScriptError`](#scripterror)

## The plugin file

Users install a plugin as one WebAssembly file, which exports `bd_sdk`, `bd_manifest` and `bd_step`. The functions here are their whole bodies. The exports must be in your own package, and its `package.blood` must name them: `ffi: Ffi { symbols: ["bd_sdk", "bd_manifest", "bd_step"] }`.

### file_sdk

```blood
pub fn file_sdk() -> u32
```

The whole body of the export `bd_sdk`, which tells the app the SDK's version:

    @export("bd_sdk")
    pub fn sdk() -> u32 { bd.plugin.file_sdk() }

### file_manifest

```blood
pub fn file_manifest(manifest: Manifest, version: str, author: str, mut out: [u8]) -> i64
```

The whole body of the export `bd_manifest`, which the app calls once to see what the plugin is. `version` is
your plugin's own, and `author` is the name that the user sees:

    @export("bd_manifest")
    pub fn manifest(mut out: [u8]) -> i64 { bd.plugin.file_manifest(MANIFEST, "1.0", "Ann", mut out) }

Types: [`Manifest`](#manifest)

### file_step

```blood
pub fn file_step(step: fn(Call) -> Step, call: [u8], mut out: [u8]) -> i64
```

The whole body of the export `bd_step`, which the app calls for each step. `step` is your plugin's function:

    @export("bd_step")
    pub fn file_step(call: [u8], mut out: [u8]) -> i64 { bd.plugin.file_step(step, call, mut out) }

Types: [`Call`](#call), [`Step`](#step)

### SDK_VERSION

```blood
pub const SDK_VERSION: SdkVersion = SdkVersion { major: 1, minor: 0 }
```

The version of this SDK. A plugin file carries the one that it was built with.

`minor` rises when something is added, and files with a lower one go on working. `major` rises when that is
impossible.

### SdkVersion

```blood
pub struct SdkVersion
```

A version of the SDK. See [`SDK_VERSION`](#sdk_version).

Fields:

- **`major`** `u32` — Rises when plugins must change.
- **`minor`** `u32` — Rises when something is added.

### BAD_CALL

```blood
pub const BAD_CALL: i64 = -1
```

What [`file_step`](#file_step) gives for a call that it cannot read.

### NO_ROOM

```blood
pub const NO_ROOM: i64 = -2
```

What [`file_manifest`](#file_manifest) and [`file_step`](#file_step) give if the answer does not fit into the buffer.
