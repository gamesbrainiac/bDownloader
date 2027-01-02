# Guide for authors of plugins

How to do the things that file hosts need, one by one. Start with [the tutorial](tutorial.md). Every type and function is
in [the reference](reference.md).

The code is from five small plugins in
[`examples/`](https://github.com/gamesbrainiac/bdownloader/tree/main/examples), which are built and tested: `fakehost` is
the tutorial's, `slowbox` a host like many real ones, with a wait and a captcha, `locker` is a host
with accounts, `relay` is a service that downloads from other hosts, and `shelf` has an API key and a picture to click.

## Waits and captchas

Return `.Wait` if the site makes the user wait. An hour is the most; for more, end with the reason `Limit`, and the app
tries again when the time is over.

Return `.Captcha` with the request for its picture, and the app shows it:

<!-- example: examples/fakehost/lib.blood -->
```blood
.Captcha {
    picture: bd.plugin.Request { url: ticket.picture.clone() },
    kind: .Text,
    wrong,
    seconds: .None,
    then: then.clone(),
}
```

- With the kind `.Text`, the answer comes as `.Typed { text }`. With `.Click`, it comes as `.Clicked { x, y }`, in the
  pixels of the picture.
- Set `wrong` if the site refused the last answer. After the fourth wrong one the app gives up.
- If the site says how long the captcha is valid, set `seconds`. They count from when the app gets the picture, and not from
  when the site made the page: for 120 seconds with a wait of 45 before the captcha, set 75.
- When they are over, the app waits for the user. You get `.CaptchaExpired` only when they want a new picture, which can be
  hours later. Show a new captcha, with `wrong: false`. If the site gives one only with a new page or another wait, start
  over, as the tutorial does. Each new one counts for the 50 requests of a link.
- For a captcha that is not a picture, end with the reason `CaptchaNotSupported`.

A click goes to the site as text, because all values in a form or a JSON body are text:

<!-- example: examples/shelf/lib.blood -->
```blood
fn send_click(key: str, turn: str, x: u64, y: u64) -> bd.plugin.Step {
    let body: bd.plugin.Body = .Json {
        fields: [
            bd.plugin.text("key", key),
            bd.plugin.text("turn", turn),
            bd.plugin.text("x", "$x"),
            bd.plugin.text("y", "$y"),
        ]
    }
    ask(bd.plugin.Request { url: "$API/unlock", body }, .Unlocking { key: key.clone(), clicked: true })
}
```

## Remembering where you are

`then` is a text, and comes back with the next call. For two or three steps, a word such as `"page"` is enough. For more, use
an enum with what each place needs:

<!-- example: examples/shelf/lib.blood -->
```blood
@derive(std.Json)
enum Doing {
    /// Getting the page of an item.
    Page
    /// Waiting until the item with this key can be unlocked.
    Waiting { key: str }
    /// Unlocking it. `clicked` says whether the request had the user's click.
    Unlocking { key: str, clicked: bool }
    /// Showing a puzzle.
    Puzzle { key: str, turn: str }
    /// Getting the file of a paid member.
    Direct
    /// Getting the page of a collection.
    Collection
}
```

Two small functions write it into `then`, and read it:

<!-- example: examples/shelf/lib.blood -->
```blood
fn ask(move request: bd.plugin.Request, move doing: Doing) -> bd.plugin.Step {
    .Ask { request, then: std.json.encode(doing) }
}
```

<!-- example: examples/slowbox/lib.blood -->
```blood
fn remembered(then: str) -> Option<Doing> {
    let doing: Option<Doing> = try std.json.decode<Doing>(then)
    doing
}
```

Each answer then goes where it belongs:

<!-- example: examples/slowbox/lib.blood -->
```blood
fn answered(then: str, answer: bd.plugin.Answer) -> bd.plugin.Step {
    let .Some(doing) = remembered(then) else { return missing("its own notes") }
    match doing {
        .Page => file_page(answer),
        .Slow { info } => captcha_page(info, answer, false),
        .Final { info } => final_answer(info, answer),
        .Captcha { .. } => missing("a step for this"),
    }
}
```

With `ask` you write `.Waiting { key }`, because Blood knows from it which type is meant. Directly in `std.json.encode(...)` it does
not, so write `Doing.Waiting { key }` there.

## Reading answers

Many sites answer with status 200 for everything, and write in the page that the file is gone. So look at the page too, before
you look for what you need:

<!-- example: examples/slowbox/lib.blood -->
```blood
    if answer.status != 200 { return .Some(.Refused { message: "Slowbox refused this (${answer.status})." }) }
    let .Some(error) = between(answer.body, "<div class=\"err\">", "</div>") else { return .None }
    if error.contains("removed or never existed") { return .Some(.Gone) }
    if error.contains("reached the limit") { return .Some(.Limit { seconds: duration(error) }) }
    .None
```

`between` is in each new plugin. `duration` reads a time in words, and `bytes` a size:

<!-- example: examples/slowbox/lib.blood -->
```blood
/// The seconds in a text such as `Please wait 43 minutes, 10 seconds.`
fn duration(text: str) -> Option<u64> {
    let words = text.split(" ")
    let total: u64 = 0
    for i in 1..words.len() {
        let number: Option<u64> = try std.num.parse_u64(words[i - 1])
        if number is .Some(n) {
            if words[i].starts_with("hour") { total = total + n * 3600 }
            if words[i].starts_with("minute") { total = total + n * 60 }
            if words[i].starts_with("second") { total = total + n }
        }
    }
    if total == 0 { .None } else { .Some(total) }
}

/// The bytes in a text such as `734.2 MB`. The site has rounded it, and that is good enough to show.
fn bytes(text: str) -> Option<u64> {
    // Some sites write `3,481 KB`.
    let words = text.replace(",", "").split(" ")
    if words.len() != 2 { return .None }
    let unit: u64 = match words[1] {
        "B" => 1,
        "KB" => 1024,
        "MB" => 1024 * 1024,
        "GB" => 1024 * 1024 * 1024,
        _ => return .None,
    }
    let number: Option<f64> = try std.num.parse_f64(words[0])
    let .Some(n) = number else { return .None }
    .Some((n * unit.to_f64()).to_u64())
}
```

`std.num.parse_u64` reads a whole number, and `std.num.parse_f64` one with a point. Blood does not turn one kind of number into
another by itself: `.to_f64()` and `.to_u64()` do.

Blood can read JSON into your own types. Fields that the type does not name are left out. If one field says which form an
answer has, such as `{"state":"busy","retry":120}`, use an enum with a `tag`. The field of a tag must be a text. For an answer such as
`{"ok":true,"url":"..."}`, and for every field that can be missing or `null`, use a struct with `Option` fields, such as
`url: Option<str>`. `blood show std.Json --docs` has all rules:

<!-- example: examples/shelf/lib.blood -->
```blood
/// What the site says after the wait or a click.
@derive(std.Json)
@std.Json(tag: "state", rename_all: "lowercase")
enum Unlocked {
    Ready { href: str, filename: str, bytes: u64 }
    Puzzle { image: str, turn: str }
    Busy { retry: u64 }
}
```

For a date, such as the end of an account, use `std.time.parse_rfc3339`. The app wants seconds, and Blood has nanoseconds:

<!-- example: examples/shelf/lib.blood -->
```blood
let time: Option<std.time.Timestamp> = try std.time.parse_rfc3339(member.ends ?? "")
let until: Option<i64> = if time is .Some(end) { .Some(end.ns / 1_000_000_000) } else { .None }
```

Text from a page can have entities, such as `&amp;`. Neither Blood nor the SDK replaces them, so copy this if you need it:

<!-- example: examples/shelf/lib.blood -->
```blood
/// Text from HTML with its usual entities as characters. `&amp;` is last, so that `&amp;lt;` becomes `&lt;`.
fn unescaped(html: str) -> str {
    html.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#34;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}
```

To see what else Blood has, use `blood map --sig std.url` for a part of its library, and `blood show std.url.resolve --docs`
for one function. What you can do with a text, such as `split`, `trim` and `contains`, is in `std.text`, and numbers are in
`std.num`. `blood show` may refuse to answer while your code has a syntax error, so correct that first.

## Accounts

List the ways to sign in, the best one first. For a user name and password:

<!-- example: examples/locker/lib.blood -->
```blood
sign_in: [.Form {
    fields: [
        bd.plugin.SignInField { secret: "user", label: "User name", hidden: false },
        bd.plugin.SignInField { secret: "password", label: "Password" },
    ]
}]
```

**Your plugin never sees a secret.** It knows only names, such as `password`. The app puts the value in when it sends the
request, and only to a host of your manifest over `https`. In an answer, the plugin gets `(secret)` in its place,
also where a page writes it as HTML, in an address, in JSON or as base64. A password of 3 characters or more is hidden
wherever it stands, so one such as `name` can take away words that you look for. With a shorter one the plugin does not run.

An account brings two more tasks. `SignIn` turns what the user typed into secrets that work, such as a token. Name every
secret that the answer has in `keep`, and the app takes it out and stores it:

<!-- example: examples/locker/lib.blood -->
```blood
fn sign_in(call: bd.plugin.Call) -> bd.plugin.Step {
    let .Answered { answer } = call.event else {
        let request = bd.plugin.Request {
            url: "$API/login",
            body: .Json { fields: [bd.plugin.secret("user", "user"), bd.plugin.secret("password", "password")] },
            keep: [bd.plugin.Keep { path: "session.token", secret: "token" }],
        }
        return .Ask { request, then: "login" }
    }
    if call.then == "account" { return account(answer) }
    // Here a 401 means the password, and not an old session.
    if answer.status == 401 { return .Failed { reason: .WrongLogin { message: "Wrong user name or password." } } }
    if answer.status != 200 { return .Failed { reason: problem(answer) } }
    ask_account()
}
```

`CheckAccount` asks whether the account still works. Both end in `.Account`:

<!-- example: examples/locker/lib.blood -->
```blood
fn check_account(call: bd.plugin.Call) -> bd.plugin.Step {
    if !call.has("token") { return .Failed { reason: .SessionEnded } }
    let .Answered { answer } = call.event else { return ask_account() }
    account(answer)
}

fn ask_account() -> bd.plugin.Step {
    let request = bd.plugin.Request { url: "$API/account", headers: [bd.plugin.bearer("token")] }
    .Ask { request, then: "account" }
}

@derive(std.Json)
struct Member {
    plan: str
    paid_until: i64
    bytes_left: u64
}

fn account(answer: bd.plugin.Answer) -> bd.plugin.Step {
    if answer.status != 200 { return .Failed { reason: problem(answer) } }
    let decoded: Option<Member> = try std.json.decode<Member>(answer.body)
    let .Some(member) = decoded else { return missing("the account") }
    let info = bd.plugin.AccountInfo {
        premium: member.plan != "Free",
        kind: member.plan,
        until: .Some(member.paid_until),
        traffic_left: .Some(member.bytes_left),
    }
    .Account { account: info }
}
```

If the site has no tokens and uses cookies, keep nothing. The app keeps the cookies of your manifest's hosts for each
account, and sends them along.

In a download, `call.has("token")` says whether there is an account. When a session has ended, end with `SessionEnded`:
the app runs `SignIn` again, and then starts the download over. On that run the kept secrets are there too.

An account is used for downloads even if its `premium` is false. If the site gives it no file, end with `AccountExpired`.
After `AccountExpired`, `TrafficUsedUp` or `WrongLogin` the app goes on with the next account, and in the end without one.

## API keys

An API key is a form with one field. What the user typed stays stored, so there is nothing to `keep`, and `SignIn` only has to
see whether the key works. `SignIn` and `CheckAccount` can then be the same function:

<!-- example: examples/shelf/lib.blood -->
```blood
/// Signing in and checking are the same here: the key either works or not, and there is no session.
fn account(call: bd.plugin.Call) -> bd.plugin.Step {
    if !call.has("key") { return wrong_key() }
    let .Answered { answer } = call.event else {
        let headers: Vec<bd.plugin.Field> = [bd.plugin.secret("X-Api-Key", "key")]
        return .Ask { request: bd.plugin.Request { url: "$API/me", headers }, then: "me" }
    }
    if answer.status == 401 { return wrong_key() }
```

`bd.plugin.secret` puts the key into a header here, and works the same in a query or a body. If the site refuses the key, end
with `WrongLogin`, also in a download. `SessionEnded` is for secrets that a new sign-in replaces.

## Signing in with a code

Some services show the user a code to enter on their website. The manifest then has `sign_in: [.Code]`. Ask for the code,
show it with `.ShowCode`, and ask every few seconds whether the user has entered it:

<!-- example: examples/relay/lib.blood -->
```blood
fn sign_in(call: bd.plugin.Call) -> bd.plugin.Step {
    match call.event {
        .Start => {
            // With a token, the session has ended. This service cannot renew one, so the user must sign in again.
            if call.has("token") { return .Failed { reason: .WrongLogin { message: "Please sign in again." } } }
            let keep: Vec<bd.plugin.Keep> = [bd.plugin.Keep { path: "device", secret: "device" }]
            .Ask { request: bd.plugin.Request { url: "$API/code", body: .Form { fields: [] }, keep }, then: "code" }
        }
        .Waited => {
            let body: bd.plugin.Body = .Form { fields: [bd.plugin.secret("device", "device")] }
            let keep: Vec<bd.plugin.Keep> = [bd.plugin.Keep { path: "token", secret: "token" }]
            .Ask { request: bd.plugin.Request { url: "$API/token", body, keep }, then: "token" }
        }
        .Answered { answer } => match call.then {
            "code" => show_code(answer),
            "token" => if answer.status == 200 {
                ask_account()
            } else if answer.status == 202 {
                // The user has not entered it yet.
                .Wait { seconds: PAUSE, then: "shown" }
            } else {
                .Failed { reason: .WrongLogin { message: "The code was not entered in time." } }
            },
            _ => account(answer),
        },
        _ => missing("a step for this"),
    }
}

fn show_code(answer: bd.plugin.Answer) -> bd.plugin.Step {
    if answer.status != 200 { return .Failed { reason: problem(answer) } }
    let decoded: Option<Code> = try std.json.decode<Code>(answer.body)
    let .Some(shown) = decoded else { return missing("the code") }
    .ShowCode { page: shown.page, code: shown.code, seconds: PAUSE, then: "shown" }
}
```

Return `.ShowCode` once only. The code stays on the screen until the run ends, and to look again you use `.Wait`. The page
must be `https` on a host of your manifest. If the service gives a token for renewing a session, keep it, and use it when
`SignIn` starts with it.

## Folders and link lists

If a link is a folder, end with `.Links`. The app puts the files in the link grabber, where the user chooses:

<!-- example: examples/locker/lib.blood -->
```blood
let links: Vec<bd.plugin.FoundLink> = []
// Each part after the first starts with the address of one file.
let parts = answer.body.split("<a class=\"file\" href=\"")
for part in parts[1..parts.len()] {
    let link: Option<std.url.Url> = try std.url.resolve(answer.url, part.split("\"")[0])
    if link is .Some(found) { links.push(bd.plugin.FoundLink { url: found.text.clone() }) }
}
if links.is_empty() { return missing("the files of the folder") }
.Links { links }
```

Each link is then treated like any other, so it may go to your plugin again. Give links to the files' pages, and not
addresses that work only for a short time. The folder itself may not be
among them. The app refuses a list of more than 500 links as a whole, so give it the first 500.

## Services for other hosts

A service, such as a multi-host premium account, takes links of other hosts. Leave out `links` in the manifest, and say
which hosts it can fetch from when the app asks:

<!-- example: examples/relay/lib.blood -->
```blood
fn list_hosts(call: bd.plugin.Call) -> bd.plugin.Step {
    let .Answered { answer } = call.event else {
        return .Ask { request: bd.plugin.Request { url: "$API/hosts" }, then: "hosts" }
    }
    if answer.status != 200 { return .Failed { reason: problem(answer) } }
    let hosts: Option<Vec<str>> = try std.json.decode<Vec<str>>(answer.body)
    let .Some(found) = hosts else { return missing("the list of hosts") }
    .Hosts { hosts: found }
}
```

If the service must fetch the file first, return `.NotReady`. The app shows the percentage and comes back:

<!-- example: examples/relay/lib.blood -->
```blood
fn job(answer: bd.plugin.Answer) -> bd.plugin.Step {
    if answer.status != 200 { return .Failed { reason: problem(answer) } }
    let decoded: Option<Job> = try std.json.decode<Job>(answer.body)
    let .Some(job) = decoded else { return missing("the job") }
    if job.url == "" { return .NotReady { percent: .Some(job.percent), seconds: 10, then: job.id } }
    .Ready { file: bd.plugin.File { request: bd.plugin.Request { url: job.url } } }
}
```

## The file

`.Ready` ends a download. Its request has no body, and may go to any host. If you know the name, the size or how many
connections the site allows, say so:

<!-- example: examples/locker/lib.blood -->
```blood
.Ready {
    file: bd.plugin.File {
        request: bd.plugin.Request { url: found.url },
        name: .Some(found.name),
        size: .Some(found.size),
        connections: .Some(4),
    }
}
```

A `size` that the site has rounded, such as `734.2 MB`, is fine: the app shows it until the download starts, and then takes the
size that the file's server gives.

Often the site answers the last form with a redirect to the file, on a host that is not in your manifest. The app does not
follow such a redirect, and you get the answer with the address in its header `Location`. There is nothing to turn off:

<!-- example: examples/slowbox/lib.blood -->
```blood
if answer.status == 302 {
    let .Some(link) = answer.header("Location") else { return missing("the address of the file") }
    return .Ready {
        file: bd.plugin.File {
            request: bd.plugin.Request { url: full(answer, link) },
            name: .Some(info.name.clone()),
            size: info.size,
            connections: .Some(1),
        }
    }
}
```

Secrets and headers are allowed only if the file is on a host of your manifest. The app may ask for the same link again
later, when the address has run out. So always get a new one.

## Errors

End with `.Failed` and the reason that fits best, because the app acts on it:

| Reason | What the app does |
|---|---|
| `Gone` | The link fails |
| `NeedAccount` | Says that the file needs an account |
| `WrongLogin` | The user has to sign in again |
| `SessionEnded` | Signs in again once, and starts over |
| `AccountExpired`, `TrafficUsedUp` | Tries the next account or service |
| `Limit` | Waits with all downloads of this host for this user |
| `TooManyRequests` | Sends nothing until the time is over |
| `NotSupported` | Tries the next service |
| `TryLater` | Tries again later |
| `CaptchaNotSupported` | Says that the captcha cannot be shown |
| `OutOfDate` | Says that the plugin is out of date, and logs what was missing |
| `Refused` | Shows the site's message |

Only some reasons have a time. If a server with too much to do answers with status 503 and says when to come back, in the
header `Retry-After`, end with `TooManyRequests` and that time. With `TryLater`, the app chooses the time itself.

It helps to have one function for all answers that are not as hoped:

<!-- example: examples/locker/lib.blood -->
```blood
/// What an answer other than 200 means for the app.
fn problem(answer: bd.plugin.Answer) -> bd.plugin.Reason {
    match answer.status {
        401 => .SessionEnded,
        402 => .TrafficUsedUp { seconds: .None },
        404 | 410 => .Gone,
        429 => .TooManyRequests { seconds: retry_after(answer) },
        _ => if answer.status >= 500 {
            .TryLater { message: "Locker has a problem (${answer.status})." }
        } else {
            .Refused { message: "Locker refused this (${answer.status})." }
        },
    }
}

fn retry_after(answer: bd.plugin.Answer) -> Option<u64> {
    let .Some(text) = answer.header("Retry-After") else { return .None }
    let seconds: Option<u64> = try std.num.parse_u64(text)
    seconds
}
```

Use `OutOfDate` whenever a page does not have what you expect. Do not guess: a wrong file is worse than none. You are not
told about a broken connection. The app handles it.

## Limits

| What | Limit |
|---|---|
| Hosts | Requests go to the hosts in the manifest, and to the host of the user's link |
| Subdomains | In `links` they are included. In `hosts` they are not, so name `img.example.com` if the pictures are there. You need not name `www.example.com` only because users have such links, but secrets and cookies go only to hosts that you name |
| Names of hosts | Full names. No `*`, no `com`, no IP address, no name that many people share, such as `github.io` |
| Requests | 50 for one link, with redirects and pictures; 400 when signing in |
| Time for one step | 5 seconds |
| Memory | 64 MB |
| An answer | 2 MB |
| A step | 256 KB, with its `then` |
| The plugin file | 8 MB |

A plugin that breaks a limit ends with `plugin error`, and only its own link fails. A plugin cannot open files, use the
network, read the clock or start programs. A plugin file that imports any function is refused.

A redirect to a host that is not in your manifest is not followed. You get the answer, with the address in its header
`Location`. That is often the file.

A redirect from `https` to `http` fails the link with `connection is not secure enough`. To look at such a redirect yourself,
turn `follow` off in the request.

## Testing

`bd.plugin.test_play` runs the plugin against written answers. The secrets and the answers of a sign-in go in like this, and
`private` names what the plugin must never see:

<!-- example: examples/locker/lib_tests.blood -->
```blood
test "signing in keeps the token, and the plugin does not see it" {
    let script = bd.plugin.Script {
        replies: [
            bd.plugin.reply("POST https://api.locker.test/login", 200, "{\"session\":{\"token\":\"made-up-token\"}}"),
            bd.plugin.reply("GET https://api.locker.test/account", 200, "{\"plan\":\"Pro\",\"paid_until\":1893456000,\"bytes_left\":5000}"),
        ],
        private: ["made-up-token"],
    }
    let played = run(signing_in(), script)?
    assert played.sent[0].body == "{\"user\":\"ann\",\"password\":\"made-up-password\"}"
    assert played.secret("token") == .Some("made-up-token")
    let info = bd.plugin.AccountInfo { premium: true, kind: "Pro", until: .Some(1_893_456_000), traffic_left: .Some(5_000) }
    assert played.outcome == .Account { account: info }
}
```

The job has the secrets that the user typed:

<!-- example: examples/locker/lib_tests.blood -->
```blood
fn known(name: str, value: str, hidden: bool) -> bd.plugin.Secret {
    bd.plugin.Secret { name: name.clone(), value: std.Redacted.new(value.clone()), hidden }
}

/// A download with an account that is signed in.
fn with_account(url: str) -> bd.plugin.Job {
    bd.plugin.Job { task: .Download { url: url.clone() }, link: 1, account: "locker/1", secrets: [known("token", "made-up-token", true)] }
}

fn signing_in() -> bd.plugin.Job {
    let secrets: Vec<bd.plugin.Secret> = [known("user", "ann", false), known("password", "made-up-password", true)]
    bd.plugin.Job { task: .SignIn, account: "locker/1", secrets }
}
```

Write a test for each page that the site can show: the file, a file that is gone, a wrong answer, a limit, and a page that has
changed. Use made-up names and tokens. A page that you saved while signed in can have your own data in it.

`bd.plugin.reply_redirect` makes an answer that is a redirect, with status 302. So this is the end of a download from a site
that redirects to the file:

<!-- example: examples/slowbox/lib_tests.blood -->
```blood
/// The redirect to the file after the right answer.
fn redirect_to_file() -> bd.plugin.Scripted {
    bd.plugin.reply_redirect("POST $LINK", FILE_URL)
}
```

A captcha that runs out is `.TooLate` in the script's `user`, in the place of `.Types`.

`bd.plugin.reply` makes an answer without headers. To test one with a header, such as `Retry-After`, write it out:

<!-- example: examples/shelf/lib_tests.blood -->
```blood
let response = bd.plugin.Response { status: 429, headers: [bd.plugin.Header { name: "Retry-After", value: "60" }] }
let played = run(with_key(.Download { url: ITEM }), bd.plugin.Script { replies: [bd.plugin.Scripted { request: DIRECT, response }] })?
```

If a test fails, these help:

- `the run ended, but this part of the script was not used` comes with how the run ended. `Fault.NotAllowed` means that the host
  is missing in `hosts` of your manifest.
- `assert` shows both sides only of texts. To see how a run ended, compare it as a text for a moment:
  `assert "${played.outcome}" == ""`.

`Played.shown` does not say whether a captcha was marked as `wrong`, nor its `seconds`. To test them, call your own function and
look at the step:

<!-- example: examples/slowbox/lib_tests.blood -->
```blood
let refused = final_answer(info, bd.plugin.Answer { status: 200, url: LINK, body: WRONG_PAGE })
assert refused is .Captcha { wrong: true, seconds: .Some(120), .. }
```

## Privacy

- Name only the hosts that the plugin needs. Users see them, and have to agree again if an update adds one.
- Do not ask for pages that the download does not need, and do not send more about the user than the site needs.
- Messages are shown to the user. Do not put a page's text into them without need.

## Publishing

Users install one file, which you can offer on your own website or as a release of your repository. bDownloader has no list of
plugins, and never fetches or updates one by itself.

1. Set the version and your name in `file_manifest`, at the end of `lib.blood`.
2. Run the tests, build the file, and check it with `bdownloader plugin check`.
3. Publish the file with its SHA-256, so that users can compare it.

**Keep the `id` the same for ever.** A file with the same `id` and the same author is an update, and keeps the
user's accounts. With another author in `file_manifest` it replaces the plugin: the app says so, shows all hosts again and
deletes the accounts. So do not change how you write your name. With another `id` it is another plugin.

A plugin built with SDK 1.0 goes on working in later versions of the app. If yours needs something newer, users of an older app
are told that it needs a newer bDownloader.
