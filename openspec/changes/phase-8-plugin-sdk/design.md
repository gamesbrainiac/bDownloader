# Design

## One interface
Built-in and installed plugins use the same `bd.plugin`: a `MANIFEST` and `step(Call) -> Step`, with plain data on both sides. `bd.plugin.Run` already treats every step as untrusted, and makes all requests itself. So an installed plugin needs no new rules for hosts, credentials, cookies or the number of requests, only another way to call `step`.

## The sandbox
The plugin file is a WebAssembly module. It exports the manifest, the SDK's version and `step`, which takes and gives the same JSON as the pipes to a worker (`docs/findings/plugins.md`). It may import nothing, or only what the trial shows that Blood's own output needs and that gives no access. A module with any other import is refused when it is added. There is no WASI, so there are no files, clock, environment or network to reach.

The engine runs inside the worker process that built-in plugins use. A crash or a bug of the engine then ends one worker, and the limits of 5 seconds and of memory stay. The engine limits the module's own memory too, which also works on macOS, where the worker's limit does not.

**Open until the trial (task 1.1):** which engine. It must be an interpreter, because one that makes machine code needs memory that is both writable and executable, and has more that can go wrong. It must have a licence that fits MIT, be maintained, limit memory and steps, and build on all our platforms. The trial also checks what Blood's WebAssembly output imports and how large it is, and whether others can use `bd.plugin` as a package from Git. If no engine fits, the owner decides again.

## Installed files
They are in the app's data folder, each under the SHA-256 of its content, with a list that has the manifest and the hosts that the user agreed to. Before a start the file is hashed again. A changed file is not run. Nothing fetches a plugin: the user gives the app a file.

A host in a manifest is a full name with at least one dot, and not an IP address, a wildcard, a name for the local network, or a public suffix such as `co.uk`.

If a built-in and an installed plugin have the same host, the user chooses. The choice is kept until one of the two goes away.

## Versions of the SDK
The SDK has a version with two numbers. The second rises when something is added, and old plugins go on working. The first rises only when that is impossible, and the app then goes on running the earlier one for at least a year. A built plugin of each released version stays in the repository and is run by the tests.

## Documentation
In `docs/plugins/`, and as pages of the website:
- **Tutorial:** from nothing to a plugin that downloads from the fake host
- **Guide:** waits, captchas, accounts and secrets, link lists, errors, limits, privacy, publishing
- **Reference:** every public item of the SDK, made from its doc comments

The code in them is taken from packages that are built and tested, so it cannot go out of date.

## Test layers
Acceptance for adding, updating, removing and choosing, with real module files. Unit tests for the checks of a module. Container tests for the sandbox with hostile modules, for the tutorial and for the author's commands. macOS and Windows run the same module files once, on a runner, before the release.
