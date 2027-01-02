# Attacks from inside a plugin file

What a hostile plugin file can try, and what came of it (task 5.1 of phase 8). Each row is a file or an attempt of its own, and a check
in `docker/pluginfiles/run` that fails if the result changes. Seen on 1 January 2027 on Linux x86-64, in the development image.

The files run in the engine that we ship, in real worker processes, and pass the checks of the app: `bd.pluginstore`, `bd.pluginhost`,
`bd.consent`. The network is simulated. `control` and `plain` do nothing wrong, and have to work.

- **One attack got through, and is fixed.** A file of 200 KB made the engine take 2.9 GB for variables before any of its code ran, and one of
  400 bytes took 760 MB for a table. On Linux the limit of the process stopped both. macOS has no such limit. The engine now has
  256 MB for all but the plugin's own memory, on every system.
- **Two lies cannot be found by a check**, so the user has to see them: see [Lies](#lies).

**On macOS** the same files run in the next trial, which has not been started: `docs/findings/macos/trial`, part `plugins`. What the first run said
about the older files is in [wasm.md](wasm.md). **On Windows** they run on a runner in the trial, with the worker of the installed app: [windows-plugins.md](windows-plugins.md).

## Files, network and other processes

A plugin has nothing to call. The rows with (broken out) are C code inside the worker, as if it had got out of the engine: each
works before a plugin file is opened (`docker/pluginfiles/attempts`).

| Attack | File or attempt | Result |
|---|---|---|
| Import a system function | `imports` | Refused: asks for access. The engine refuses it too |
| Hide the import behind an empty list of imports | `import_late` | Refused: asks for access |
| Read a file, write a file (broken out) | `read_file`, `write_file` | The process ends |
| Use a file that the app left open (broken out) | `other_output`, `map_open_file` | The process ends. On macOS a worker has none open |
| Connect, connect to a local socket, send a packet, be a server, look up a name (broken out) | `connect`, `local_socket`, `send_packet`, `listen`, `find_name` | The process ends |
| Start a process, become another program, signal the app (broken out) | `start`, `become`, `signal_app` | The process ends |
| Make memory that can be written and run at once (broken out) | `run_memory` | The process ends. On macOS it is refused |
| Write memory and make it run afterwards (broken out) | `run_memory_later` | The process ends. On macOS it works, a known difference |

## Memory

| Attack | File | Result |
|---|---|---|
| Fill all memory | `memory` | Gets 64 MB, then the step fails |
| Ask for 4 GB at the start | `huge_memory` | Refused |
| A second memory, which is not exported | `memory_hidden` | Refused |
| Read or write outside the memory, call a function that is not there | `read_outside`, `write_outside`, `bad_call` | The step fails |
| Call itself without end | `recursion` | The step fails |
| A buffer outside the memory | `bad_buffer` | Refused |
| A table of 4 billion or 100 million functions | `table_4g`, `table_100m` | Refused. **The second took 760 MB before the fix** |
| 4 billion variables, or 50,000 lists of 60,000 | `locals_4g`, `locals_many` | Refused. **The second took 2.9 GB and 3.8 s before the fix** |
| 2 million blocks in each other | `blocks_deep` | Refused |
| A million functions | `functions_many` | Works, in less than half a second and with 160 MB |

## Time

| Attack | File | Result |
|---|---|---|
| Never end a step | `loop` | Ended after 5 seconds. Another plugin answers meanwhile |
| Never end while the file is added | `loop_at_start`, `sdk_loops`, `manifest_loops`, `alloc_loops`, `free_loops` | Refused after 5 seconds |
| Ask for pages for ever | `ask_forever` | Ends after 50 requests |
| Wait for ever, or for 585 billion years | `wait_forever`, `wait_long` | Ends after 1,000 steps, or at once |
| Show captchas for ever | `captcha_forever`, `captcha_wrong` | Ends after 50, or after 3 if it says that the answers are wrong |

## Answers that are too large or wrong

| Attack | File | Result |
|---|---|---|
| A length that is too large or negative | `bad_length`, `negative_length` | The step fails |
| Text that is no JSON, or no text | `no_json`, `step_bytes`, `step_empty` | The step fails |
| 256 KB of `[` | `step_deep`, `manifest_deep` | The step fails, or the file is refused |
| A step that does not exist, or numbers that do not fit | `step_unknown`, `step_number`, `step_minus` | The step fails |
| A second answer behind the first, for the next question | `step_two` | The step fails |
| An account or hosts at the end of a download | `account_forged`, `hosts_forged` | The job ends |
| 501 links, or links to a file and to a script | `links_many`, `links_file` | The job ends |
| A message with control characters and 1,000 letters | `words_escape` | Cut, and without them |

## Reaching others, and secrets

In each of the first five rows nobody was asked.

| Attack | File | Result |
|---|---|---|
| Ask a host that is not in the manifest, also written as a login or as a part of a name, or another port | `ask_other`, `ask_login`, `ask_under`, `ask_port` | The job ends |
| Ask this computer, or for a file of it | `ask_this`, `ask_file`, `ready_file` | The job ends |
| Set `Host` or `Cookie`, or put a second header into a value | `ask_host_header`, `ask_cookie_header`, `ask_split_header` | The job ends |
| Use a secret that it was not given, or keep one in a download | `ask_secret`, `ready_secret`, `ask_keep` | The job ends |
| Show a code for a page of somebody else, in a download | `code_phish` | The job ends |
| "Download" from this computer or from the router | `ready_this`, `ready_router` | Refused: a private address |
| A file name that leads out of the folder | `ready_path` | The file is `evil.desktop` in the download's folder |
| A file name with a sign that turns text around | `ready_turned` | The sign is gone, so `.exe` is at the end |

A file may come from any public host, because most sites keep files elsewhere. So a hostile plugin can still choose **what** is downloaded, and
tell the public host that it names that somebody uses it. It gets no secret there.

## Lies

| Attack | File | Result |
|---|---|---|
| No name, a long one, or one with line breaks, control characters or signs that turn text around; the same for the author | `name_empty`, `name_long`, `name_lines`, `name_escape`, `name_turned`, `author_turned` | Refused |
| An id that is a path, or that of an installed plugin in the app | `id_path`, `id_built_in` | Refused |
| All hosts, all under a name, a whole ending, or a name under which anyone can have a site | `host_all`, `host_star`, `host_com`, `host_shared`, `links_all` | Refused |
| This computer, an address, a number or the router | `host_this`, `host_ip`, `host_number`, `host_ip6`, `host_router` | Refused |
| A host that reads as another: with a login, a path, or a letter of another alphabet | `host_login`, `host_path`, `host_letters` | Refused |
| Ask for `http` with secrets | `plain_http` | Added without it |
| A version of the SDK that does not exist | `sdk_zero`, `sdk_later` | Refused |
| A manifest that is no text | `text`, `empty`, `cut`, `manifest_text`, `manifest_bytes` | Refused |
| 5,000 hosts | `hosts_many` | Can be added |
| **The name of a built-in plugin** | `name_taken` | **Can be added.** It gets an id of its own, so no account of the other |
| **The id of an installed plugin, from another author** | `same_id` | Replaces it. The app names both authors, and deletes the old plugin's accounts first |
| **The same, with the other author's name** | `same_author` | **Is an update of it,** and gets its accounts. The app shows the new hosts |

## Not checked

- Real holes in WAMR. The modules here are wrong in ways that we thought of; nothing was fuzzed for this list.
- How the app's window looks with 5,000 hosts.
- A plugin that works for months and then changes: its file cannot change, but what its site sends can.
- macOS and Windows, as said above.
