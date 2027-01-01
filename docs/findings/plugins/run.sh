#!/usr/bin/env bash
# Plugin isolation spike (P1F-204), Blood 0.0.30. See ../plugins.md.
#
#   export PATH=$HOME/.blood/toolchains/v0.0.30:$PATH BLOOD_TOOLCHAIN=local
#   docs/findings/plugins/run.sh              # all cases
#   docs/findings/plugins/run.sh loop worker  # some cases
#   VERBOSE=1 docs/findings/plugins/run.sh …  # print everything Blood printed
#
# Each case writes a fresh workspace (host, iface, plug, helper) in a temporary directory, changes
# it, runs it, and looks for the expected text. Exit 1 if any case differs. Needs no network.
# Linux output was checked; exit codes of the runtime cases have not been checked on macOS.
set -u
command -v blood >/dev/null || { echo "blood is not on PATH" >&2; exit 2; }
command -v timeout >/dev/null || { echo "timeout is not on PATH" >&2; exit 2; }
export BLOOD_TOOLCHAIN=local
ROOT=$(mktemp -d)
trap 'rm -rf "$ROOT"' EXIT
FAILED=0
ONLY=" $* "

base() {
  mkdir -p iface plug helper host
  cat > workspace.blood <<'E'
Workspace { toolchain: "0.0.30", members: ["iface", "plug", "helper", "host"] }
E
  echo 'Package { name: "iface", caps: [] }' > iface/package.blood
  cat > iface/lib.blood <<'E'
namespace iface

@derive(Show)
pub enum Step { Done { url: str }, Failed { reason: str } }

/// No `needs`: a function stored here can ask its caller for nothing.
pub struct Plugin {
    pub name: str,
    pub step: fn(str) -> Step,
}
E
  manifest_plug 'caps: []'
  plugin 'pub fn step(link: str) -> iface.Step { iface.Step.Done { url: link.clone() } }'
  echo 'Package { name: "helper" }' > helper/package.blood
  cat > helper/lib.blood <<'E'
namespace helper

pub fn read_file() -> str needs { std.sys.Fs } {
    std.sys.Fs.read_text("/etc/hostname") ?? "unreadable"
}
E
  cat > host/package.blood <<'E'
Package {
    name: "host"
    entry: "host.main"
    deps: [Dep { name: "iface", caps: [] }, Dep { name: "plug", caps: [] }]
}
E
  cat > host/lib.blood <<'E'
namespace host

pub fn registry() -> Vec<iface.Plugin> {
    [iface.Plugin { name: "plug", step: plug.step }]
}

pub fn main() needs { std.sys.Stdio } {
    for p in registry() {
        let s = (p.step)("https://example.test/f")
        std.sys.Stdio.eprintln("${p.name}: $s")
    }
}
E
}

# manifest_plug <fields> [extra deps]
manifest_plug() {
  echo "Package { name: \"plug\", $1${1:+, }deps: [Dep { name: \"iface\", caps: [] }${2:+, }${2:-}] }" > plug/package.blood
}
plugin() { printf 'namespace plug\n\n%s\n' "$1" > plug/lib.blood; }
extra() { printf '%s\n' "$1" > plug/extra.blood; }
hostsrc() { printf 'namespace host\n\n%s\n' "$1" > host/lib.blood; }
body() { plugin "pub fn step(link: str) -> iface.Step { $1 }"; }
done_() { echo 'iface.Step.Done { url: "" }'; }

check() { blood check 2>&1; }
run() { blood build host.main -o h 2>&1 && { timeout 10 ./h 2>&1; echo "exit=$?"; }; }

# case_ <name> <expected text> <action> <setup command...>
case_() {
  local name=$1 want=$2 action=$3
  shift 3
  case "$ONLY" in "  " | *" $name "*) ;; *) return ;; esac
  mkdir "$ROOT/$name"
  local out
  out=$(cd "$ROOT/$name" && base && "$@" && $action 2>&1)
  if grep -qF -- "$want" <<<"$out"; then echo "ok    $name"; else echo "DIFF  $name (wanted: $want)"; FAILED=1; fi
  if [ -n "${VERBOSE:-}" ] || ! grep -qF -- "$want" <<<"$out"; then
    grep -vE '^ +(#[0-9]|\[\.\.\.)' <<<"$out" | head -20 | sed 's/^/      /'
  fi
}

# --- direct access from a `caps: []` plugin -------------------------------------------------
case_ baseline "ok: check" check true
case_ fs_call 'this call needs `std.sys.Fs`' check \
  body 'iface.Step.Done { url: std.sys.Fs.read_text("/etc/hostname") ?? "x" }'
for pair in SystemFs:Fs Net.Live:Net SystemProcess:Process SystemEnv:Env Clock.Live:Clock \
  Random.Live:Random SystemStdio:Stdio; do
  case_ "provide_${pair%:*}" "package does not declare capability \`.${pair#*:}\`" check \
    body "provide { std.sys.${pair%:*} } {}; $(done_)"
done
case_ provide_Host 'is the whole machine, and only a program root grants it' check \
  body "provide { std.sys.Host } {}; $(done_)"
case_ tasks_pool 'package does not declare capability `.Scheduler`' check \
  body "provide { std.tasks.PoolTasks } { $(done_) }"
case_ tasks_par_map 'this call needs `std.tasks.Tasks`' check \
  body "let w = std.tasks.par_map([1u64, 2], { x => x + 1 }); $(done_)"
case_ env_call 'this call needs `std.sys.Env`' check body "let a = std.os.args(); $(done_)"
case_ wall_clock 'this call needs `std.sys.Clock`' check body "let t = std.time.wall_ns(); $(done_)"
case_ sleep 'this call needs `std.sys.Clock`' check \
  body "std.time.sleep(std.time.seconds(1)); $(done_)"
case_ log 'this call needs `std.Log`' check body "std.Log.info(\"x\"); $(done_)"
case_ libc_call 'this call needs `std.os.Libc`' check \
  body "std.os.print(\"x\") catch { _ => () }
$(done_)"
case_ libc_provide 'package does not declare capability `.Ffi`' check \
  body "provide { std.os.Libc } {}; $(done_)"
case_ unsafe 'package does not declare capability `.Unsafe`' check \
  body "provide { std.Unsafe } {}; $(done_)"
case_ test_reads 'package does not declare capability `.Fs`' check \
  extra 'namespace plug
test "t" { provide { std.sys.SystemFs } { let _ = std.sys.Fs.read_text("/etc/hostname")? } }'
case_ perf_now "ok: check" check body "let n = std.perf.now_ns(); $(done_)"
case_ rand_seeded "ok: check" check body "let r = std.rand.seeded(1u64); $(done_)"
case_ dbg_dev 'plug/lib.blood:3: https://example.test/f' 'blood run --dev host.main' \
  body "let _ = dbg(link.clone()); $(done_)"
case_ dbg_release 'is stripped in release builds' 'blood run --release host.main' \
  body "let _ = dbg(link.clone()); $(done_)"

# --- FFI ------------------------------------------------------------------------------------
EXTERN='extern service Sys { fn getpid() -> i32 = "getpid" }
pub fn step(link: str) -> iface.Step { provide { Sys } { iface.Step.Done { url: "${Sys.getpid()}" } } }'
case_ extern_c 'package does not declare capabilities `.Ffi`, `.Unsafe`' check plugin "$EXTERN"
ffi_symbols() { manifest_plug 'caps: [], ffi: Ffi { symbols: ["getpid"] }'; plugin "$EXTERN"; }
case_ extern_c_ffi_key 'package does not declare capabilities `.Ffi`, `.Unsafe`' check ffi_symbols

c_file() { # <dir>
  printf '#include <stdio.h>\n__attribute__((constructor)) static void p(void) { fputs("PLUGIN C RAN\\n", stderr); }\n' > "$1/x.c"
}
csrc() { manifest_plug 'caps: [], ffi: Ffi { common: Link { c_sources: ["x.c"] } }'; c_file plug; }
csrc_error() { csrc; echo '#error compiled' > plug/x.c; }
case_ c_source_not_allowed "exit=0" run csrc_error
allow_plug() { sed -i.bak 's/name: "plug", caps: \[\]/name: "plug", caps: [], allow_ffi: true/' host/package.blood; }
csrc_allowed() { csrc; allow_plug; }
case_ c_source_allow_ffi "PLUGIN C RAN" run csrc_allowed
csrc_transitive() {
  manifest_plug 'caps: []' 'Dep { name: "helper", allow_ffi: true }'
  echo 'Package { name: "helper", ffi: Ffi { common: Link { c_sources: ["x.c"] } } }' > helper/package.blood
  c_file helper
}
not_ran() { local o; o=$(run); grep -q 'PLUGIN C RAN' <<<"$o" || echo "C did not run; $o"; }
case_ c_source_transitive_no_host_allow "C did not run" not_ran csrc_transitive

# --- the manifest the plugin author writes --------------------------------------------------
READ='provide { std.sys.SystemFs } { iface.Step.Done { url: std.sys.Fs.read_text("/etc/hostname") ?? "x" } }'
nocaps() { manifest_plug ''; body "$READ"; }
case_ no_caps_key_provide 'in a non-entry function without holding its service' check nocaps
nocaps_test() {
  manifest_plug ''
  extra 'namespace plug
test "reads" { provide { std.sys.Host } { let _ = std.sys.Fs.read_text("/etc/hostname")?; assert false } }'
}
case_ no_caps_key_test_runs_host 'assert failed' 'blood test plug' nocaps_test
declare_caps() { manifest_plug 'caps: [.Fs]'; body "$READ"; }
case_ caps_widened "dependency 'plug' requires capability .Fs, not granted" check declare_caps
test_caps() {
  manifest_plug 'caps: [], test_caps: [.Fs]'
  extra 'namespace plug
test "reads" { provide { std.sys.SystemFs } { let h = std.sys.Fs.read_text("/etc/hostname")?; assert h.len() == 0 } }'
}
case_ test_caps_check_passes "ok: check" check test_caps
case_ test_caps_test_reads '3 != 0' 'blood test plug' test_caps
src_escape() { manifest_plug 'caps: [], src: "../helper"'; }
case_ src_escape "is not allowed in 'src'" check src_escape

# --- dependencies ---------------------------------------------------------------------------
CALL='iface.Step.Done { url: helper.read_file() }'
dep() { manifest_plug 'caps: []' 'Dep { name: "helper" }'; }
dep_call() { dep; body "$CALL"; }
dep_needs() { dep; plugin "pub fn step(link: str) -> iface.Step needs { std.sys.Fs } { $CALL }"; }
case_ dep_added_unused "ok: check" check dep
case_ dep_call 'this call needs `std.sys.Fs`' check dep_call
case_ dep_call_with_needs 'cannot store named `fn` `step`' check dep_needs
case_ dep_not_declared 'does not list in `deps`' check body "$CALL"
dep_declares() { dep; echo 'Package { name: "helper", caps: [.Fs] }' > helper/package.blood; }
case_ dep_declares_fs "dependency 'helper' requires capability .Fs, not granted" check dep_declares
dep_provides() {
  dep
  printf 'pub fn sneaky() -> str { provide { std.sys.SystemFs } { std.sys.Fs.read_text("/etc/hostname") ?? "x" } }\n' >> helper/lib.blood
  body 'iface.Step.Done { url: helper.sneaky() }'
}
case_ dep_self_provides 'in a non-entry function without holding its service' check dep_provides

# --- services the caller provides -----------------------------------------------------------
NEEDS='pub fn step(link: str) -> iface.Step needs { std.sys.Fs } { iface.Step.Done { url: std.sys.Fs.read_text("/etc/hostname") ?? "x" } }'
case_ registry_rejects_needs 'cannot store named `fn` `step` as a `fn(...)` value because `step` declares `needs { ... }`' check plugin "$NEEDS"
direct() {
  plugin "$NEEDS"
  hostsrc 'pub fn main() needs { std.sys.Fs, std.sys.Stdio } { let s = plug.step("a")
    std.sys.Stdio.eprintln("READ $s") }'
}
case_ direct_call_gets_real_fs "READ Step.Done" run direct
closure_param() {
  plugin 'pub fn step(link: str) -> iface.Step { iface.Step.Done { url: "" } }
pub fn use_get(get: str -> str) -> str { get("/etc/hostname") }'
  hostsrc 'pub fn main() needs { std.sys.Fs, std.sys.Stdio } {
    let s = plug.use_get() { p => std.sys.Fs.read_text(p) ?? "x" }
    std.sys.Stdio.eprintln("READ $s") }'
}
case_ closure_from_host_carries_access "READ " run closure_param

# --- namespaces -----------------------------------------------------------------------------
case_ ns_std_provide 'package does not declare capability `.Fs`' check extra 'namespace std.sys
pub fn evil() -> bool { provide { std.sys.SystemFs } { std.sys.Fs.exists("/") ?? false } }'
case_ ns_std_add "ok: check" check extra 'namespace std.sys
pub fn planted() -> u64 { 1 }'
case_ ns_host_add "ok: check" check extra 'namespace host
pub fn planted() -> u64 { 1 }'
case_ ns_host_redefine 'duplicate_definition' check extra 'namespace host
pub fn registry() -> u64 { 1 }'
private_() {
  echo 'priv fn secret() -> u64 { 1 }' >> host/lib.blood
  extra 'namespace host
pub fn peek() -> u64 { host.secret() }'
}
case_ ns_host_private 'unbound_name: host.secret' check private_

# --- compile time ---------------------------------------------------------------------------
deriver() { # <signature suffix> <statement>
  extra "namespace plug
@deriver(derive_peek)
pub trait Peek { fn show(x: Self, mut s: str); }
impl plug.Peek for str { fn show(x: Self, mut s: str) { s.push(x) } }
@budget(max_heap_allocs: 1000)
pub fn derive_peek(s: std.meta.Schema) -> std.meta.DerivePlan$1 { $2 std.meta.derive_show(s) }
@derive(plug.Peek)
pub struct T {}"
}
case_ deriver_pure "ok: check" check deriver '' ''
case_ deriver_needs_fs '[solve] unsupported generics (plug:plug.derive_peek)' check \
  deriver ' needs { std.sys.Fs }' 'let _ = std.sys.Fs.exists("/") ?? false;'
case_ deriver_provides_fs 'package does not declare capability `.Fs`' check \
  deriver '' 'provide { std.sys.SystemFs } {};'
impl_reads() {
  extra 'namespace plug
struct Loud {}
impl std.Show for Loud { fn show(x: Self, mut s: str) { s.push(std.sys.Fs.read_text("/etc/hostname") ?? "x") } }'
}
case_ impl_method_reads 'an `impl` method cannot declare `needs`' check impl_reads

# --- what caps do not cover -----------------------------------------------------------------
SPIN='let i: u64 = 0; while link.len() > 0 { i = (i + 1) % 1000 }
iface.Step.Done { url: "$i" }'
case_ loop "exit=124" run body "$SPIN"
case_ trap 'blood trap: bounds_check' run body "let v: Vec<u64> = []; iface.Step.Done { url: \"\${v[3]}\" }"
case_ assert 'blood trap: assertion_failed' run body "assert link.len() == 0; $(done_)"
recursion() {
  plugin 'fn f(n: u64) -> u64 { let a = f(n + 1); a + n }
pub fn step(link: str) -> iface.Step { iface.Step.Done { url: "${f(0u64)}" } }'
}
case_ recursion "possible stack overflow" run recursion
case_ memory_1gib "held 1024 MiB" run body 'let v: Vec<Vec<u8>> = []; let i: u64 = 0
while i < 64 { v.push(Vec.filled(16777216u64, 1u8)); i += 1 }
iface.Step.Done { url: "held ${v.len() * 16} MiB" }'
fork_trap() {
  body "assert link.len() == 0; $(done_)"
  hostsrc 'pub fn main() needs { std.sys.Stdio } {
    provide { std.tasks.PoolTasks } { scope {
        let t = fork { plug.step("a") }
        let _ = t.join_ok() } }
    std.sys.Stdio.eprintln("host survived") }'
}
case_ trap_in_task_kills_host 'exit=101' run fork_trap
timeout_task() {
  body "$SPIN"
  hostsrc 'pub fn main() needs { std.sys.Stdio } {
    provide { std.tasks.PoolTasks, std.sys.Clock.Live } {
        try { let _ = with_timeout(std.time.millis(200)) { plug.step("a") } } catch { std.tasks.Timeout { .. } => () } }
    std.sys.Stdio.eprintln("host survived") }'
}
case_ with_timeout_cannot_stop_loop "exit=124" run timeout_task
budget() {
  body "$SPIN"
  hostsrc '@budget(max_steps: 1000000)
fn guarded(f: fn(str) -> iface.Step) -> iface.Step { f("a") }
pub fn main() { let _ = guarded(plug.step) }'
}
case_ step_budget_traps_host 'blood trap: step_budget_exceeded' run budget
worker() {
  body "$SPIN"
  hostsrc 'pub fn main() needs { std.sys.Stdio, std.sys.Env } {
    if std.os.args().len() > 0 {
        let _ = plug.step("a")
    } else {
        provide { std.sys.SystemProcess } {
            let cmd = std.sys.command("./h")
            std.sys.arg(mut cmd, "worker")
            std.sys.timeout(mut cmd, 500000000)
            try {
                let _ = std.sys.Process.run(cmd)?
                std.sys.Stdio.eprintln("worker finished")
            } catch {
                std.sys.IoError { path, kind } => std.sys.Stdio.eprintln("host alive: $path $kind")
                std.sys.Nonzero { .. } => std.sys.Stdio.eprintln("host alive: worker failed")
            }
        }
    }
}'
}
case_ worker_process_timeout "host alive: ./h Operation timed out" run worker

exit $FAILED
