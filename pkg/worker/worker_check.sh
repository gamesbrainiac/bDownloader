#!/bin/sh
# Runs the sample plugin in a real worker process, breaks a worker in several ways, and measures it.
# It builds a small app in a temporary directory, because this package may not start processes itself.
#
#   pkg/worker/worker_check.sh       needs blood on PATH; exit 1 if a case differs
set -eu
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/app" "$tmp/sample"
cp -r "$here" "$tmp/worker"
cp -r "$here/../plugin" "$tmp/plugin"
cp -r "$here/../consent" "$tmp/consent"
# The sample becomes a package of its own, as real plugins are.
mv "$tmp/plugin/sample_tests.blood" "$tmp/sample/lib.blood"
rm "$tmp"/worker/*_tests.blood "$tmp"/plugin/*_tests.blood "$tmp"/consent/*_tests.blood

cat >"$tmp/workspace.blood" <<'W'
Workspace { toolchain: "0.0.30", members: ["app", "consent", "plugin", "sample", "worker"] }
W
cat >"$tmp/sample/package.blood" <<'P'
Package { name: "bd.plugin.sample", caps: [], deps: [Dep { name: "bd.plugin", caps: [] }] }
P
cat >"$tmp/app/package.blood" <<'P'
Package {
    name: "app"
    entry: "app.main"
    caps: [.Clock, .Env, .Process, .Scheduler, .Stdio]
    deps: [
        Dep { name: "bd.consent", caps: [] }
        Dep { name: "bd.plugin", caps: [] }
        Dep { name: "bd.plugin.sample", caps: [] }
        Dep { name: "bd.worker", caps: [] }
    ]
}
P
cat >"$tmp/app/main.blood" <<'B'
namespace app

const LINK: str = "https://sample.test/f/1"
/// Higher than the limit that a worker keeps itself, for the case that the system has none, as on macOS.
const NO_LIMIT: u64 = 17_179_869_184

/// Misbehaves as the link says.
fn bad_step(call: bd.plugin.Call) -> bd.plugin.Step {
    let .Download { url } = call.task else { return .Hosts { hosts: [] } }
    match url {
        "loop" => {
            let n: u64 = 1
            while n != 0 { n = (n * 3 + 1) % 1_000_003 + 1 }
            .Hosts { hosts: ["$n"] }
        }
        "index" => {
            let none: Vec<str> = []
            .Hosts { hosts: [none[url.len()].clone()] }
        }
        "recursion" => .Hosts { hosts: ["${deep(url.len())}"] },
        "memory" => {
            let all: Vec<u64> = []
            while all.len() < 1_000_000_000 { all.push(all.len()) }
            .Hosts { hosts: ["${all.len()}"] }
        }
        "long" => .Hosts { hosts: [letters(bd.plugin.STEP_LIMIT)] },
        _ => .Hosts { hosts: [] },
    }
}

fn letters(n: u64) -> str { std.text.from_utf8_lossy(Vec.filled<u8>(n, 'a')) }

fn deep(n: u64) -> u64 { if n == 0 { 0 } else { deep(n + 1) + n % 7 } }

fn registry() -> Vec<bd.plugin.Plugin> {
    [
        bd.plugin.Plugin { manifest: bd.plugin.sample.MANIFEST, step: bd.plugin.sample.step },
        bd.plugin.Plugin { manifest: bd.plugin.Manifest { id: "bad", name: "Bad", hosts: [] }, step: bad_step },
    ]
}

fn say(ok: bool, line: str, mut failed: bool) needs { std.sys.Stdio } {
    std.sys.Stdio.eprintln("${if ok { "ok  " } else { "FAIL" }} $line")
    if !ok { failed = true }
}

fn since(from: u64) -> u64 needs { std.sys.Clock } { (std.sys.Clock.now() - from) / 1_000 }

fn bad(url: str) -> bd.plugin.Call {
    bd.plugin.Call { task: .Download { url: url.clone() }, event: .Start }
}

/// How long a call with a page of `size` bytes takes, in microseconds.
fn page(mut w: bd.worker.Worker, size: u64) -> u64 needs { bd.worker.Programs, bd.worker.Pace, std.sys.Clock } {
    let answer = bd.plugin.Answer { status: 200, url: LINK, body: letters(size) }
    let call = bd.plugin.Call { task: .Download { url: LINK }, event: .Answered { answer }, then: "page" }
    let from = std.sys.Clock.now()
    for _ in 0..50 { let _ = w.step(call) }
    since(from) / 50
}

pub fn main() -> u8 {
    provide { std.sys.Host } {
        let args = std.os.args()
        if args.len() > 1 {
            try { provide { std.tasks.PoolTasks } { bd.worker.serve(registry())? } } catch {
                std.sys.IoError { .. } | std.json.Bad { .. } => return 1
            }
            return 0
        }
        provide { bd.worker.Programs.Live, bd.worker.Pace.Live } { check(args[0]) }
    }
}

fn check(program: str) -> u8 needs { bd.worker.Programs, bd.worker.Pace, std.sys.Clock, std.sys.Stdio } {
    let failed = false
    let command = bd.worker.WorkerCommand { program: program.clone(), args: ["worker", "plugins"], memory: bd.worker.MEMORY }
    let sample = bd.worker.Worker.new(command, "sample")
    defer bd.worker.Worker.stop(move sample)
    let broken = bd.worker.Worker.new(command, "bad")
    defer bd.worker.Worker.stop(move broken)

    let script = bd.plugin.Script {
        replies: [
            bd.plugin.reply("GET $LINK", 200, "wait=30"),
            bd.plugin.reply("GET $LINK/captcha.png", 200, "picture"),
            bd.plugin.reply_redirect("POST $LINK/free", "https://cdn.test/a"),
        ],
        user: [.Types { text: "cat" }],
    }
    let job = bd.plugin.Job { task: .Download { url: LINK }, link: 1 }
    let free: Option<bd.plugin.Played> = try bd.plugin.play_with(bd.plugin.sample.MANIFEST, job, script) { call =>
        sample.step(call)
    }
    let done = if free is .Some(p) { p.outcome is .Ready { .. } && p.shown == ["wait 30", "captcha text"] } else { false }
    say(done, "sample: a wait and a captcha", mut failed)

    let secrets: Vec<bd.plugin.Secret> = [
        bd.plugin.Secret { name: "user", value: std.Redacted.new("alice"), hidden: false },
        bd.plugin.Secret { name: "password", value: std.Redacted.new("hunter2") },
    ]
    let login = bd.plugin.Script {
        replies: [
            bd.plugin.reply("POST https://api.sample.test/login", 200, "{\"data\":{\"token\":\"tok-123\"}}"),
            bd.plugin.reply("GET https://api.sample.test/me", 200, "{\"premium\":true}"),
        ],
    }
    let signing = bd.plugin.Job { task: .SignIn, account: "sample/1", secrets }
    let signed: Option<bd.plugin.Played> = try bd.plugin.play_with(bd.plugin.sample.MANIFEST, signing, login) { call =>
        sample.step(call)
    }
    let known = if signed is .Some(p) { p.outcome is .Account { .. } } else { false }
    say(known, "sample: an account", mut failed)

    let cases: Vec<(str, bd.plugin.Fault)> = [
        ("index", .Crashed),
        ("recursion", .Crashed),
        ("memory", .Crashed),
        ("long", .BadMessage),
        ("loop", .NoAnswer),
    ]
    for (url, want) in cases {
        let from = std.sys.Clock.now()
        let got = broken.step(bad(url))
        let took = since(from) / 1_000
        let what = match got {
            .Err(fault) => "$fault",
            .Ok(_) => "an answer",
        }
        say(what == "$want", "$url: $what after $took ms", mut failed)
        say(broken.step(bad("")).is_ok(), "  and the next link works", mut failed)
    }

    let unlimited = bd.worker.Worker.new(bd.worker.WorkerCommand { program: program.clone(), args: ["worker", "plugins"], memory: NO_LIMIT }, "bad")
    let from = std.sys.Clock.now()
    let got = unlimited.step(bad("memory"))
    say(got == .Err(.Crashed), "memory, without a limit of the system: $got after ${since(from) / 1_000} ms", mut failed)
    unlimited.stop()

    let starts: u64 = 0
    for _ in 0..20 {
        let fresh = bd.worker.Worker.new(command, "bad")
        let from = std.sys.Clock.now()
        let _ = fresh.step(bad(""))
        starts += since(from)
        fresh.stop()
    }
    std.sys.Stdio.eprintln("start and first call: ${starts / 20} us")
    std.sys.Stdio.eprintln("call: ${page(mut sample, 100)} us, with 100 KB: ${page(mut sample, 100_000)} us, with 2 MB: ${page(mut sample, 2_000_000)} us")
    if failed { 1 } else { 0 }
}
B
cd "$tmp"
blood build app.main -o "$tmp/check" >"$tmp/log" 2>&1 || { cat "$tmp/log"; exit 1; }
"$tmp/check" "$tmp/check"

# What an idle worker holds, on Linux.
if [ -r /proc/self/status ]; then
    mkfifo "$tmp/in"
    "$tmp/check" worker plugins <"$tmp/in" &
    exec 3>"$tmp/in"
    sleep 1
    grep -E '^(VmPeak|VmRSS)' "/proc/$!/status"
    exec 3>&-
    wait
fi
