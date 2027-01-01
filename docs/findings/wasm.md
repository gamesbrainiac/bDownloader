# Plugins as WebAssembly files (Blood 0.0.30)

**Answer:** it works. A plugin written with `bd.plugin` builds to one WebAssembly file without any import,
and WAMR 2.4.6's classic interpreter runs it from Blood. Every hostile file that we tried is stopped. Two
things had to change for it: the SDK became a package without the app's half of `bd.plugin`, and
plugin files must be built without SIMD.

Checked on Linux x86-64, and on macOS 15 on arm64 as described below. To run it again:

```sh
export PATH=$HOME/.blood/toolchains/v0.0.30:$PATH
docs/findings/wasm/run.sh DIR                 # build, measure, attack; exit 1 if a file is not stopped
pkg/plugin/file_check.sh                      # the SDK as a package from Git
docs/findings/wasm/mutate.sh DIR              # changed files under AddressSanitizer, after run.sh
docs/findings/wasm/compare/compare.sh DIR     # the other engines, after run.sh
```

## The plugin file

```sh
BLOOD_CPU=-mno-simd128 blood build PLUGIN --target wasm32-unknown-unknown --emit cdylib --opt s -o plugin.wasm
```

- **Imports:** none. With `wasm32-wasip1` it imports `proc_exit`, so we do not use that target.
- **Exports:** `memory`, `__wasm_call_ctors`, `blood_alloc`, `blood_free`, `__blood_last_trap_ptr`, and the
  plugin's own `@export` functions, which need `ffi: Ffi { symbols: [..] }` in its manifest. In the trial these are
  `bd_manifest(out, size) -> i64` and `bd_step(call, size, out, size) -> i64`. They take and write JSON in
  buffers that the host made with `blood_alloc`, and give the length.
- **Size** of the sample plugin:

| | with SIMD | without SIMD |
|---|---|---|
| default | 153 KB | not built |
| `--opt 2` | not built | 302 KB |
| `--opt s` | 134 KB | 276 KB |
| `--opt z` | 89 KB | not built |

- **A trap** is WebAssembly's `unreachable`. The module refuses every later call, so it must be thrown away.
  `__blood_last_trap_ptr` points to a record with the reason and the place, which could help `plugin check`.
  Its layout is not documented.

## Which engine

All are interpreters that make no machine code. Times are for the sample plugin in the same C program,
without SIMD, in one run of `compare.sh`. Sizes include that test program.

| | WAMR 2.4.6, classic | WAMR 2.4.6, fast | wasm3 0.9.0 | toywasm 76 | wasmi 2.0.6 |
|---|---|---|---|---|---|
| Licence | Apache 2.0 with LLVM exception | same | MIT | BSD, 2 clauses | MIT or Apache 2.0 |
| Written in | C | C | C | C | Rust |
| Upkeep | Bytecode Alliance; release 17 Nov 2026 | same | one person, "minimal maintenance" in its README; release 24 Aug 2026 | one person; release 31 May 2026 | mainly one person; release 11 Dec 2026; two audits, of 0.31 and 0.36 to 0.38 |
| Security reports | private reports, advisories, fixed releases | same | no policy in the repository | no policy in the repository | private reports |
| Limit on memory | yes, with a gap (below) | same | a field inside the engine; a function only on `main` | yes, on all its memory | in Rust, not in its C API |
| Limit on steps | yes | yes | only on `main` | none; can be interrupted | yes |
| SIMD | no | yes | no | yes | yes |
| Size | 272 KB | 357 KB | 217 KB | 349 KB | 4.2 MB |
| Load | 3.0 ms | 10.8 ms | 13.1 ms | 3.1 ms | 2.7 ms, and 3.6 ms in the first call |
| Page of 100 KB | 13.6 ms | 7.4 ms | 5.1 ms | 48 ms | 5.4 ms |
| Page of 2 MB | 255 ms | 194 ms | 94 ms | 905 ms | 107 ms |
| The same with SIMD | refused | 60 ms | refused | 317 ms | 41 ms |

**Known vulnerabilities**, from a web search, not from a complete database:
- **WAMR:** [CVE-2025-64713](https://nvd.nist.gov/vuln/detail/CVE-2025-64713) and
  [CVE-2026-54912](https://www.tenable.com/cve/CVE-2026-54912) are memory errors in the fast interpreter's
  loader, [CVE-2026-54914](https://osv.dev/vulnerability/CVE-2026-54914) in WASI, and
  [CVE-2025-58749](https://nvd.nist.gov/vuln/detail/CVE-2025-58749) a hang in the JIT. We compile none of these parts.
  [CVE-2026-54913](https://osv.dev/vulnerability/CVE-2026-54913) let a module read a little of the host's stack, in
  code that we do compile. All are fixed in 2.4.6.
- **wasm3:** memory errors in 0.5.0, such as [CVE-2024-34249](https://osv.dev/vulnerability/CVE-2024-34249) and
  [CVE-2022-28966](https://nvd.nist.gov/vuln/detail/CVE-2022-28966). We could not confirm that 0.9.0 fixes them. Its check of
  a module's code is new, and runs only when a function is first used.
- **wasmi:** [CVE-2025-66627](https://osv.dev/vulnerability/CVE-2025-66627), a use of freed memory, fixed before 2.0.
- **toywasm:** none found, which for so small a project says little.

**Choice: WAMR's classic interpreter.** It has an organisation and a process for security behind it, both limits, and
no part in the code that had most of its reported memory errors. It is the slowest but one, and fast enough: see below. Blood's own compiler
step builds it from `c_sources`, so it needs no CMake and no library for each platform.

**What speaks for wasmi:** an engine in C that has a memory error lets a hostile file run code in the worker,
and the worker is an ordinary process of the user. Rust makes that much less likely. The price is a Rust toolchain, 16
packages with its own, a shim of our own for the memory limit, 4 MB, and a library to build for each platform. Changing
later does not change plugin files.

## Measured from Blood

`native` is `pkg/worker/worker_check.sh` on the same machine, 4 cores. `file` is the same worker protocol with the
engine inside the worker.

| | native | file |
|---|---|---|
| Start and first call | 1.8 ms | 5.5 ms |
| One call | 0.03 ms | 0.9 ms |
| Page of 100 KB | 0.46 ms | 15 ms |
| Page of 2 MB, the most allowed | 12 ms | 290 ms |
| Program | | 748 KB, all of it |

Opening the file is 2.5 ms of the start. The module used 5.3 MB for the page of 2 MB.

## Hostile files

Each has all exports of a plugin and breaks one rule; `control` breaks none and answers. The module may have 64 MB and, in
the first column, 500 million steps for each call. The app always sees a fault, and goes on.

| File | What stops it |
|---|---|
| Endless loop | `instruction limit exceeded` after 2.1 s; without that limit the app's 5 seconds |
| Endless loop in the start function | only the app's 5 seconds: the engine does not count steps there |
| Takes memory without an end | gets no more than 64 MB, 23 ms |
| Declares 4 GB | our shim: `its memory is too large` |
| Endless recursion | `wasm operand stack overflow` |
| Imports `path_open` | our shim: `imports wasi_snapshot_preview1.path_open`, before any of its code runs |
| Cut off, text, empty, wrong type | `WASM module load failed: …` |
| Reads, writes or fills outside its memory | `out of bounds memory access` |
| Gives the host a buffer outside its memory | the shim's check of the address |
| Gives a length longer than the buffer | our shim: `the answer is longer than its buffer` |
| Calls a function that does not exist | `undefined element` |

`mutate.sh` changed one or two bits of the sample plugin 900 times. 223 files could still be opened and 208 answered.
AddressSanitizer and UBSan reported nothing. That is a short test, not a fuzzing campaign.

The engine that we ship is tested with files like these by `docker/pluginfiles/run`, which compiles them from C.

## Rules for `pkg/wasm`

1. **Check the declared memory yourself.** WAMR raises the host's limit to what the module declares.
2. **Take WAMR's printing away** (`BH_VPRINTF`). It prints some failures to the standard output, which is the pipe to
   the app, and the app then sees a bad message.
3. **Do not call `__wasm_call_ctors`.** WAMR calls it, and the start function, when it makes the instance.
4. **Check the imports before making the instance**, because that already runs code.
5. Look up addresses again after each call, and check each against the memory's size.
6. Compile without WASI, libc, fast interpreter, AOT and SIMD. Leave its signal handlers off too
   (`WASM_DISABLE_HW_BOUND_CHECK`), since Blood has its own.
7. Keep the 5 seconds and the worker. The limit of steps only makes a loop end sooner.

8. **Give up the process's rights before a file is opened**, as below. If that fails, open none.

## A worker without rights

A memory error in the engine could run code of a plugin file in the worker, with all that the user may do. So
`pkg/wasm/rights.c` takes the rights from the whole process, for good, before it opens the first file.

| | What takes them | State |
|---|---|---|
| Linux | `no_new_privs` and a seccomp filter | done, tried on x86-64 |
| macOS | `sandbox_init` with `(version 1)(deny default)(deny dynamic-code-generation)` | works on macOS 15.8 on arm64, in a [run](https://github.com/gamesbrainiac/bDownloader/actions/runs/53211439642) on GitHub |
| Windows | nothing from inside: the app must start the worker with a restricted token or in an AppContainer, in a job object | not written. Workers do not start there yet, because `bd.worker` uses `/bin/sh` |

Where there is no way, or it fails, the worker refuses every file.

**Plugin files are left out of the first experimental version for Windows.** The app there must say so where plugins are added,
and not start a worker for a file. The built-in plugins need workers too, so `bd.worker` still has to start them without
`/bin/sh`.

### macOS

`.github/workflows/macos-trial.yml` tries it, only when a person starts it. `docs/findings/macos/trial` says what each part asks.
Two runs, on macOS 15.8.3 on arm64, said:

- **Our profile works as it is,** in an unsigned program and in one signed with the hardened runtime. Every hostile file is refused or stopped
  as on Linux.
- **The profile also refuses memory that can be written and run at once.** WAMR asked for such memory with the flag `MAP_JIT`, which only its
  compilers need, and we have none. `packaging/wamr/add` takes the flag away. The second run tried it beside the old profile.
- Everything builds, and the tests of all packages, deletion on APFS, the SDK from Git and the template pass.

| After our profile | |
|---|---|
| Write and read the pipes, memory, clock, random numbers, threads | work |
| Read, write or look for a file | refused |
| Start a process, become another program, signal the app | refused |
| The services of the clipboard, the Keychain, the window server and the settings | not found |
| Make a socket | **works**, but reaches nobody by itself |
| Connect to a server or a local socket, send a packet, be a server, look up a name | refused |
| Memory that can be written and run at once (`MAP_JIT`) | refused |
| Write memory, and make it run afterwards (`mprotect`) | **works**, also in the signed program |
| Read and write a file that was open before | **works** |
| `RLIMIT_AS` and `RLIMIT_DATA` | `Invalid argument`: there is no such limit |

Apple's own profile `pure-computation` gave the same answers, but allows `MAP_JIT`.

**What we did about it:**
- **Open files.** The sandbox takes back nothing that is open, so a worker must not get anything. Its standard error is `/dev/null`.
  Blood marks its own files so that new processes do not get them, but a library may not. So on macOS the shell that starts a worker first closes
  all but the two pipes and `/dev/null`. If it cannot, it starts nothing. `docker/pluginfiles/attempts` leaves two files open in the app and checks what the worker has.
- **Memory of built-in plugins.** The process looks at the most memory that it ever used, every 50 ms while a step runs, and ends above
  512 MB. It does so on every system. Without a limit of the system, a plugin that fills the memory ended after 0.16 s here. Before, macOS ended it
  only after the 5 seconds. Plugin files have their 64 MB in the engine, and
  the engine itself has 256 MB for a file's code, tables and variables: see [the attacks](plugin-attacks.md).
- **Memory that can be made to run later** is a known difference to Linux: the profile has no rule that refuses it. It gives an attacker nothing new to reach: it only makes it easier to use a hole in
  the engine, after which the sandbox still holds.

The worker had only its two pipes and `/dev/null`, and the built-in plugin that fills the memory was stopped. Not tried: the engine and profile
in the same program as the app, as plugin files there need a click in the window.

Notarisation is not tried.

### Linux

**What is left on Linux:** reading the standard input, writing the standard output, memory that cannot be run, `futex`,
the clock, random numbers, and ending. Every other system call ends the process with SIGSYS, and the app sees a plugin
error, as after any crash. New memory must not be of a file: until this was checked, a file that something in the app had left
open could be read and changed by mapping it.

`strace` showed what the worker needs. After the start it only reads, writes and takes memory. One thing was in the way:
WAMR looks up the end of the stack, and glibc opens `/proc/self/maps` for it. WAMR remembers the answer, so the shim asks
once before it gives up the rights.

`docker/pluginfiles/attempts` tries 14 things from C code inside the worker: read and write a file, connect to a server and
to a local socket, send a packet, be a server, look up a name, start a process, become another program, signal the app, make memory that can be run, at once or later, write to another open
file, and map one. Each works before a plugin file is opened, and ends the process afterwards.

- **Landlock is not used.** It limits which paths can be opened, and the filter lets nothing open a path.
- **Built-in plugins' workers keep their rights.** They run no code that we have not compiled.
- **This does not protect what the app sends.** Code that broke out still sees the page that the plugin is asked about, and
  can answer with any step. The app checks each step as before, and the worker never has a stored secret.

## The SDK as a package from Git

At the trial, an author's package with `Dep { name: "bd.plugin", source: .Git { url, rev, path: "pkg/plugin" }, caps: [] }` locked, passed
`blood test` and built. `bd.consent` came along by itself. But **`blood check` and `blood lint` refused it**:
`bd.plugin.Programs.Live`, `Pace.Live`, `serve` and three others needed `.Process`, `.Clock`, `.Stdio` and `.Fs`, and
granting these at the author's `Dep` did not help, since our manifests say `caps: []`.

So task 1.2 split them: `bd.worker` has the process, and `bd.store` deletes the app's data. What is left in `bd.plugin` and
`bd.consent` needs no access, and all commands pass. Keep it so: `pkg/plugin/file_check.sh` fails if one function there
needs access. An author gets both packages, and `play` runs a plugin with the app's own rules.

## Not checked

- Windows x86-64 and Linux arm64. WAMR has code for each, and its own CI builds it on Windows.
  Our list of `c_sources` has Linux and macOS.
- The filter on arm64: it has the same names there, and only compiles here.
- WAMR's own tests, and a real fuzzing run.
- The hostile files in the other engines.
- Advisories in a database: `api.osv.dev` is not reachable from here. Look again before the release, and at each new WAMR release.
- The worker in the app's real binary.
- A real repository on GitHub as the SDK's source; `file_check.sh` uses `file://` with Blood's switch for local tests.
