# Plugin isolation (Blood 0.0.30)

**Answer:** `caps: []` confines the plugin's normal code, but it is not enough on its own. The
compiler refused every way a `caps: []` plugin tried to reach the machine from its functions. It
does not protect against a manifest that says something else (`test_caps`, no `caps` line, or
`allow_ffi` from us), against access we hand over, or against loops and traps.

Checked on Linux x86-64. Each row is a case in [plugins/run.sh](plugins/run.sh):

```sh
export PATH=$HOME/.blood/toolchains/v0.0.30:$PATH BLOOD_TOOLCHAIN=local
docs/findings/plugins/run.sh            # all cases; exit 1 if one differs
VERBOSE=1 docs/findings/plugins/run.sh fs_call test_caps_test_reads
```

"…" cuts off the rest of a message. The plugin has `caps: []` unless the row says otherwise.

## Attempts

| Attempt (case) | Result: what Blood printed, or "allowed" |
|---|---|
| Call `std.sys.Fs` (`fs_call`) | ``this call needs `std.sys.Fs`, which the enclosing definition does not hold — write `needs { std.sys.Fs }` on it, or provide it at the root`` |
| Provide `SystemFs` in a function (`no_caps_key_provide`) | ``cannot provide layer `std.sys.SystemFs` in a non-entry function without holding its service: …`` |
| Provide network, process, env, clock, random or stdio layer (`provide_*`) | ``cannot provide `std.sys.Net.Live`: package does not declare capability `.Net` `` (likewise `.Process`, `.Env`, `.Clock`, `.Random`, `.Stdio`, `.Fs`) |
| Provide `std.sys.Host` (`provide_Host`) | ``` `std.sys.Host` is the whole machine, and only a program root grants it: …``` |
| Arguments, wall clock, sleep, log (`env_call`, `wall_clock`, `sleep`, `log`) | ``this call needs `std.sys.Env` …``, ``… `std.sys.Clock` …``, ``… `std.Log` …`` |
| Tasks (`tasks_par_map`, `tasks_pool`) | ``this call needs `std.tasks.Tasks` …``; ``cannot provide `std.tasks.PoolTasks`: package does not declare capability `.Scheduler` `` |
| `std.os.print`; provide `std.os.Libc` (`libc_*`) | ``this call needs `std.os.Libc` …``; ``cannot provide `std.os.Libc`: package does not declare capability `.Ffi` `` |
| `std.Unsafe` (`unsafe`) | ``cannot provide `std.Unsafe`: package does not declare capability `.Unsafe` `` |
| Own `extern service`, with or without `ffi:` (`extern_c*`) | ``cannot provide `plug.Sys`: package does not declare capabilities `.Ffi`, `.Unsafe` `` |
| `ffi` with `c_sources`, no `allow_ffi` on our `Dep` (`c_source_not_allowed`, `…_transitive_…`) | allowed to build; the C is **not compiled** (an `#error` in it passes) and does not run |
| Same, with `allow_ffi: true` on every `Dep` to it (`c_source_allow_ffi`) | **allowed: a C constructor in the plugin runs at program start** |
| Test reads a file (`test_reads`) | ``cannot provide `std.sys.SystemFs`: package does not declare capability `.Fs` `` |
| Plugin adds `test_caps: [.Fs]` to itself (`test_caps_*`) | **allowed: check passes and `blood test` reads the file** |
| Plugin drops its `caps` line (`no_caps_key_test_*`) | **allowed: its test provides `std.sys.Host`**. Its ordinary functions still cannot provide |
| Plugin declares `caps: [.Fs]` (`caps_widened`) | `dependency 'plug' requires capability .Fs, not granted in Dep { name: "plug", caps: [...] }` |
| `src: "../helper"` (`src_escape`) | `'../helper' is not allowed in 'src': a path stays inside its package, …` |
| Adds a dependency with full access, unused (`dep_added_unused`) | allowed |
| … and calls its `needs { Fs }` function (`dep_call`) | ``this call needs `std.sys.Fs` …`` |
| … declaring `needs` to pass it on (`dep_call_with_needs`) | ``cannot store named `fn` `step` as a `fn(...)` value because `step` declares `needs { ... }`; …`` |
| Dependency provides `SystemFs` itself (`dep_self_provides`) | ``cannot provide layer `std.sys.SystemFs` in a non-entry function without holding its service: …`` |
| Dependency declares `caps: [.Fs]` (`dep_declares_fs`) | `dependency 'helper' requires capability .Fs, not granted in Dep { name: "helper", caps: [...] } and exceeding own caps ceiling` |
| Uses a package it does not list (`dep_not_declared`) | ``… which package `plug`'s `package.blood` does not list in `deps`: …`` |
| `needs { std.sys.Fs }` entry point in the registry (`registry_rejects_needs`) | same ``cannot store named `fn` `step` …`` refusal |
| Host calls that function directly (`direct_call_gets_real_fs`) | **allowed: reads the real file** |
| Host passes a closure that reads (`closure_from_host_carries_access`) | **allowed: the plugin gets what the closure does** |
| File declares `namespace std.sys` or `host` and adds items (`ns_*_add`) | **allowed** (no extra access: `ns_std_provide` is refused with `.Fs`) |
| … redefines a host item, or calls a host `priv fn` (`ns_host_redefine`, `_private`) | `duplicate_definition`; `unbound_name: host.secret` |
| `@deriver` with `needs`, or providing (`deriver_*`) | `[solve] unsupported generics (plug:plug.derive_peek)`; ``… does not declare capability `.Fs` `` |
| `impl std.Show` that reads (`impl_method_reads`) | ``this call needs `std.sys.Fs` … an `impl` method cannot declare `needs` `` |

## Not covered by `caps`

| What (case) | Result |
|---|---|
| `std.perf.now_ns()`, `std.rand.seeded` (`perf_now`, `rand_seeded`) | allowed |
| `dbg` (`dbg_dev`, `dbg_release`) | allowed; prints to stderr in `--dev`; release: ``` `dbg` is stripped in release builds``` |
| Endless loop (`loop`) | runs until killed from outside |
| `with_timeout` around it (`with_timeout_cannot_stop_loop`) | **does not stop it** (cancelling is cooperative) |
| `@budget(max_steps: …)` on a host wrapper (`step_budget_traps_host`) | stops it by **killing the program**: `blood trap: step_budget_exceeded` |
| Trap, also inside a forked task (`trap`, `assert`, `trap_in_task_kills_host`) | program exits 101: `blood trap: bounds_check`, `assertion_failed` |
| Deep recursion (`recursion`) | `blood crash: SIGSEGV (signal 11) … (possible stack overflow)` |
| Memory (`memory_1gib`) | allowed: held 1 GiB |
| Host runs the plugin in a child process with `std.sys.timeout` (`worker_process_timeout`) | host survives: `Operation timed out` |

## Rules for the plugin host

1. **Check plugin manifests in `scripts/verify`; the compiler will not.** Each `plugins/*/package.blood`
   has `caps: []` written out, no `test_caps`, `ffi` or `src`, and only dependencies from a short
   allowed list (`bd.plugin` and other `caps: []` packages), in `deps` and `test_deps` alike. Run
   this check **before** `blood check`/`blood test`: tests run code.
2. Every `Dep` on a plugin says `caps: []`. No `Dep` or `Grant` that leads to a plugin has
   `allow_ffi` or `allow_callbacks`.
3. **The registry type is the compile-time guarantee:** `step: fn(Event) -> Step`, a stored `fn`
   with no `needs`. `Event` and `Step` are plain data: no function values, handles or services.
4. The host reaches a plugin only through the registry. It never calls a plugin function directly
   and never passes a plugin a closure. The generator writes only `bd.plugins.x.step` references.
5. Plugin files declare only their own `namespace` (also a `scripts/verify` check). Ban `dbg` and
   `std.perf.now_ns` there too: `dbg` could print credentials in a dev build.
6. **Run plugin steps in a worker process** (the app's own binary in a worker mode). Nothing
   in-process stops a loop or survives a trap. See "The worker process" below.
7. The request limit and host-name checks stay in the host, as design.md says.

## The worker process

Measured with `pkg/worker/worker_check.sh` (P4AP-103), which runs the sample plugin and broken ones
through `bd.worker.Worker` and `bd.worker.serve`, over pipes. Linux x86-64, 4 cores that other work
kept busy, several runs. The program is small: it has no window and no TLS.

| What | Result |
|---|---|
| Start and first call (mean of 20) | 2 to 6 ms |
| One call (mean of 50) | 0.004 to 0.06 ms |
| One call with a page of 100 KB | 0.3 to 0.6 ms |
| One call with a page of 2 MB, the most allowed | 8 to 10 ms |
| Memory when idle | 2.3 MB in use, 3.5 MB of addresses |
| Index out of range, or endless recursion | the call fails within 15 ms |
| Endless loop | the call fails after 5.0 s |
| A plugin that fills its memory, with a limit of 512 MB | the call fails after 0.1 to 0.2 s |
| The same with a limit of 16 GB, to see that the limit matters | does not fail that way |
| A step of more than 256 KB | refused |

After each failure the next call works, in a new process.

`docker/plugins/run` (P4AP-202) has the same in a program with curl, AWS-LC and the network layers, as the
app will have. A start with the first call takes 1.6 to 2.2 ms, once 4.8 ms, and an idle worker has 2.8 MB in
use, 8.2 MB of addresses and one thread. So 512 MB of addresses are plenty there. It also kills the workers during a
download: the busy worker's link fails at once, and the download goes on.

**Keep workers running**, since a start costs about as much as 100 calls. Blood's `Process` cannot set a
memory limit, so the worker starts through `/bin/sh` with `ulimit -v`, which limits addresses and not
memory in use. macOS was not tried. As far as we know it does not enforce this limit, so there a plugin
could fill the memory for up to 5 seconds.

## Unchecked

- macOS, and what its `/bin/sh` does with `ulimit -v`.
- The worker in the real app's binary, which also has the window. Measure it there again.
- `ld_flags`, `archives` and `@export`/`@c_fn` from an `ffi` package, with or without `allow_ffi`.
- Packages fetched from Git (they get no access by default, per `blood guide packages`).
- That the deriver `needs` message is a deliberate refusal: it reads like a compiler limitation.
