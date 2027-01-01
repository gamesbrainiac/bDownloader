# Tutorial: your first plugin

A plugin teaches bDownloader one file host. This tutorial goes from nothing to a plugin for the **fake host**, a file
host for trying things out. It makes its users wait 30 seconds and type a captcha, as many real ones do.

You need Blood 0.0.30, Clang and `wasm-ld`. You do not need the source of bDownloader.

## 1. Make the plugin

```sh
bdownloader plugin new fakehost
cd fakehost
blood pkg lock
blood test
```

The folder `fakehost` now has a small plugin that works, with tests that need no network:

| File | What it is |
|---|---|
| `lib.blood` | the plugin |
| `lib_tests.blood` | its tests |
| `package.blood` | the package: its name, and the plugin SDK with its exact version |
| `README.md` | the commands of this tutorial |

In the next steps you replace most of `lib.blood` and `lib_tests.blood`. Keep their first lines with `namespace fakehost`,
the functions `between` and `run`, and the three exports at the end of `lib.blood`.

## 2. Look at the site

Before you write anything, go through a download in your browser and look at the source of each page. On the fake host,
the link is `https://fakehost.test/f/1`. Write down what each page has, as constants at the top of `lib_tests.blood`:

<!-- example: examples/fakehost/lib_tests.blood -->
```blood
const LINK: str = "https://fakehost.test/f/1"

const FILE_PAGE: str = """
    <h1 class="name">file-1.bin</h1>
    <span class="size">100000</span>
    <a class="free" href="/f/1/free">Free download</a>
    """

const TICKET_PAGE: str = """
    <span class="wait">30</span>
    <form action="/f/1/get" method="post">
    <input type="hidden" name="ticket" value="t1">
    <div class="captcha"><img src="/captcha/1.png"><input name="answer"></div>
    </form>
    """
```

After a wrong answer, the site shows another captcha and no wait. After the right one, it links to the file:

<!-- example: examples/fakehost/lib_tests.blood -->
```blood
const WRONG_PAGE: str = """
    <p class="captcha-wrong">Wrong answer.</p>
    <span class="wait">0</span>
    <form action="/f/1/get" method="post">
    <input type="hidden" name="ticket" value="t1">
    <div class="captcha"><img src="/captcha/2.png"><input name="answer"></div>
    </form>
    """

const DONE_PAGE: str = """
    <a class="download" href="/dl/k7/100000/file-1.bin">Download</a>
    """
```

## 3. Say which hosts

The manifest in `lib.blood` is what the app knows of your plugin before it runs it. Users see the hosts and agree to them
before the plugin is used, so name only those that it needs.

<!-- example: examples/fakehost/lib.blood -->
```blood
pub const MANIFEST: bd.plugin.Manifest = bd.plugin.Manifest {
    id: "fakehost"
    name: "Fake host"
    // Links to these hosts and their subdomains come to this plugin.
    links: ["fakehost.test"]
    // The plugin's requests may go to these hosts only.
    hosts: ["fakehost.test"]
}
```

## 4. Say what to do next

A plugin does nothing itself. The app calls its function `step` and says what happened. The plugin answers what to do next:
make a request, wait, show a captcha, or end with the file.

The plugin keeps nothing between two calls. Each step that goes on has a text `then`, which comes back with the next
call. Here it says which page was asked for.

<!-- example: examples/fakehost/lib.blood -->
```blood
pub fn step(call: bd.plugin.Call) -> bd.plugin.Step {
    // There are no accounts here, so `Download` is the only task.
    let .Download { url } = call.task else {
        return .Failed { reason: .NotSupported { message: "only downloads" } }
    }
    match call.event {
        // A captcha that has run out needs a new ticket, so that starts over too.
        .Start | .CaptchaExpired => .Ask { request: bd.plugin.Request { url: url.clone() }, then: "page" },
        .Answered { answer } => if call.then == "page" { file_page(answer) } else { ticket_page(answer) },
        .Waited => show_captcha(call.then, false),
        .Typed { text } => send_answer(call.then, text),
        .Clicked { .. } => .Failed { reason: .CaptchaNotSupported },
    }
}
```

## 5. Read the pages

The first page has the link of the free download. If the file is gone, the site answers with 404. If the link is not
there, the site has changed, and the user has to know that the plugin is out of date:

<!-- example: examples/fakehost/lib.blood -->
```blood
/// The file's own page, with the link of the free download.
fn file_page(answer: bd.plugin.Answer) -> bd.plugin.Step {
    if answer.status == 404 { return .Failed { reason: .Gone } }
    let .Some(free) = between(answer.body, "<a class=\"free\" href=\"", "\"") else { return missing("the free download") }
    .Ask { request: bd.plugin.Request { url: full(answer, free) }, then: "ticket" }
}
```

The second page has three things that the plugin needs later: where to send the form, the ticket, and the captcha's
picture. They go into `then` as JSON:

<!-- example: examples/fakehost/lib.blood -->
```blood
/// What the plugin must remember while the user waits and looks at the captcha.
@derive(std.Json)
struct Ticket {
    action: str
    number: str
    picture: str
}

/// The page with the wait and the captcha. Once the ticket was sent, it is the page with the file instead.
fn ticket_page(answer: bd.plugin.Answer) -> bd.plugin.Step {
    if between(answer.body, "<a class=\"download\" href=\"", "\"") is .Some(link) {
        let path = link.split("/")
        let name = path[path.len() - 1].clone()
        return .Ready { file: bd.plugin.File { request: bd.plugin.Request { url: full(answer, link) }, name: .Some(name) } }
    }
    let .Some(action) = between(answer.body, "<form action=\"", "\"") else { return missing("the form") }
    let .Some(number) = between(answer.body, "name=\"ticket\" value=\"", "\"") else { return missing("the ticket") }
    let .Some(picture) = between(answer.body, "<img src=\"", "\"") else { return missing("the captcha") }
    let ticket = Ticket { action: full(answer, action), number, picture: full(answer, picture) }
    let then = std.json.encode(ticket)

    let wait: Option<u64> = try std.num.parse_u64(between(answer.body, "<span class=\"wait\">", "<") ?? "")
    let .Some(seconds) = wait else { return missing("the waiting time") }
    if seconds > 0 { return .Wait { seconds, then } }
    show_captcha(then, answer.body.contains("class=\"captcha-wrong\""))
}
```

`.Ready` is the end: the app downloads the file, and can pause and continue it. The plugin has nothing to do with that.
Without a `name`, the app names the file after the user's link, which here ends with `1`.

## 6. Ask the user

The app gets the picture and shows it. The user's answer comes back as `.Typed`, and goes to the site with the ticket, as
the page's own form would send it:

<!-- example: examples/fakehost/lib.blood -->
```blood
fn show_captcha(then: str, wrong: bool) -> bd.plugin.Step {
    let .Some(ticket) = remembered(then) else { return missing("its own notes") }
    .Captcha {
        picture: bd.plugin.Request { url: ticket.picture.clone() },
        kind: .Text,
        wrong,
        seconds: .None,
        then: then.clone(),
    }
}

/// Sends the form of the page, as a browser would.
fn send_answer(then: str, typed: str) -> bd.plugin.Step {
    let .Some(ticket) = remembered(then) else { return missing("its own notes") }
    let fields: Vec<bd.plugin.Field> = [bd.plugin.text("ticket", ticket.number), bd.plugin.text("answer", typed)]
    .Ask { request: bd.plugin.Request { url: ticket.action.clone(), body: .Form { fields } }, then: "sent" }
}

fn remembered(then: str) -> Option<Ticket> {
    let ticket: Option<Ticket> = try std.json.decode<Ticket>(then)
    ticket
}
```

Two small functions are left. A page's links are often only paths, so they are completed with the address of the page:

<!-- example: examples/fakehost/lib.blood -->
```blood
/// The page is not as expected. The app tells the user that the plugin is out of date.
fn missing(what: str) -> bd.plugin.Step {
    .Failed { reason: .OutOfDate { missing: what.clone() } }
}

/// A page's link as a whole address.
fn full(answer: bd.plugin.Answer, link: str) -> str {
    let found: Option<std.url.Url> = try std.url.resolve(answer.url, link)
    if found is .Some(url) { url.text.clone() } else { link.clone() }
}
```

`between`, which finds the text between two others, is already in `lib.blood`.

## 7. Test it

A test gives the site's answers and what the user does. The plugin runs with the app's own rules, but without a network
and without real waits. Change `run` in `lib_tests.blood` so that it also takes the user's answers:

<!-- example: examples/fakehost/lib_tests.blood -->
```blood
fn run(replies: Vec<bd.plugin.Scripted>, user: Vec<bd.plugin.UserDoes>) -> bd.plugin.Played
    needs { std.test.Asserts } fails { bd.plugin.ScriptError } {
    let plugin = bd.plugin.Plugin { manifest: MANIFEST, step }
    let job = bd.plugin.Job { task: .Download { url: LINK }, link: 1 }
    bd.plugin.test_play(plugin, move job, bd.plugin.Script { replies: replies.clone(), user: user.clone() })?
}
```

Then replace the three tests with these:

<!-- example: examples/fakehost/lib_tests.blood -->
```blood
test "a free download" {
    let played = run(
        [
            bd.plugin.reply("GET $LINK", 200, FILE_PAGE),
            bd.plugin.reply("GET $LINK/free", 200, TICKET_PAGE),
            bd.plugin.reply("GET https://fakehost.test/captcha/1.png", 200, "a picture"),
            bd.plugin.reply("POST $LINK/get", 200, DONE_PAGE),
        ],
        [.Types { text: "4711" }],
    )?
    assert played.shown == ["wait 30", "captcha text"]
    assert played.sent[3].body == "ticket=t1&answer=4711"
    let .Ready { download } = played.outcome else { assert false; return }
    assert download.url.expose() == "https://fakehost.test/dl/k7/100000/file-1.bin"
    assert download.name == .Some("file-1.bin")
}

test "a wrong answer brings another captcha" {
    let played = run(
        [
            bd.plugin.reply("GET $LINK", 200, FILE_PAGE),
            bd.plugin.reply("GET $LINK/free", 200, TICKET_PAGE),
            bd.plugin.reply("GET https://fakehost.test/captcha/1.png", 200, "a picture"),
            bd.plugin.reply("POST $LINK/get", 200, WRONG_PAGE),
            bd.plugin.reply("GET https://fakehost.test/captcha/2.png", 200, "a picture"),
            bd.plugin.reply("POST $LINK/get", 200, DONE_PAGE),
        ],
        [.Types { text: "1111" }, .Types { text: "4711" }],
    )?
    assert played.shown == ["wait 30", "captcha text", "captcha text"]
    assert played.outcome is .Ready { .. }
}

test "a file that does not exist" {
    let played = run([bd.plugin.reply("GET $LINK", 404, "")], [])?
    assert played.outcome == .Failed { reason: .Gone }
}

test "a page that has changed" {
    let played = run([bd.plugin.reply("GET $LINK", 200, "<h1>Our new design</h1>")], [])?
    assert played.outcome == .Failed { reason: .OutOfDate { missing: "the free download" } }
}
```

```sh
blood test
blood check
blood lint
```

If the plugin asks for something that the test does not expect, the test fails and shows both requests:

```text
the plugin made another request than the script has
  made:    GET https://fakehost.test/f/1/free
  written: GET https://fakehost.test/f/2/free
```

## 8. Build and install it

```sh
BLOOD_CPU=-mno-simd128 blood build fakehost --target wasm32-unknown-unknown --emit cdylib --opt s -o fakehost.wasm
bdownloader plugin check fakehost.wasm
```

The first command makes one file, without the SIMD instructions that the app does not run. The second says what the app will
say about it: its name, version and hosts, or why it would be refused.

Add `fakehost.wasm` to the plugins in the app, and agree to its hosts. From then on, links of `fakehost.test` go to your
plugin.

## Next

- [The guide](guide.md): accounts, link lists, services, errors, limits and publishing
- [The reference](reference.md): every type and function of the SDK
