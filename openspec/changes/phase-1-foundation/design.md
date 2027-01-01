# Design

## Checks
`scripts/verify` runs these in order and names the first that fails:
toolchain version, `blood check`, `blood lint`, format, unit tests, `haemo check`, `haemo test`, trace, conformance (offline), package access, secret scan, `openspec validate --all --strict`, `boardy validate`.

The format check covers whitespace only (`.editorconfig`), because Blood 0.0.30 has no formatter: `blood fmt` says that it is not implemented.

`scripts/verify --docker` runs the same script in the pinned image. That is the normal way to run it.

## Where checks run
| When | What | Why |
|---|---|---|
| Commit | Format, lint and secret scan of staged files | Takes seconds |
| Push | `scripts/verify --docker` | Finds problems before CI |
| Pull request to `main` | The same image and script, once, on Linux | Proof that does not depend on one machine |
| Release tag, or by hand | macOS verify and builds | macOS minutes are expensive |

CI does not run on pushes to branches, or for changes to documentation only.

## Step conformance
Haemo's generated tests list each step's text next to the function it calls. The tool reads those pairs and the function's source, including functions it calls in the same step file. It asks Jev one yes/no question for each pair:
- Given: does the code set up what the step says?
- When: does the code do what the step says?
- Then: does the code check what the step says, and fail if it is not so?

A pair passes if its probability is above 0.7. Exactly 0.7 fails.

**Results are kept** in `conformance/report.json`, keyed by a SHA-256 of the question, the step and the code. Only new or changed pairs are sent, so most runs send nothing. CI recomputes the keys and checks the report without a key or network access. The report says what was judged, not who judged it, so a reviewer must still look at changes to it.

A trial with Jev 1.14 gave 0.92 for a matching step, 0.02 for an empty body and 0.02 for a check of the wrong value.

**When a pair fails**, fix the code or make the step say what is really checked. Do not reword a step until it scores well.

**What is sent:** step text and step source from this public repository. No user data exists at this point.

## Privacy
`bd.consent` has the gate. `bd.net` takes a *reason* with every request: `UserLink`, `Account`, `Plugin` for a link the user added, or `Consented(id)`. There is no reason for anything else, so a request without one does not compile. Consents are off by default, stored with their text and time, and can be taken back.

The container test is independent of that code: the app runs in a network where every name resolves to a recorder, and the recorder must see nothing.

## Plugin isolation
Plugin packages have `caps: []`. They return descriptions of requests, and the host makes them. The compiler refuses a plugin that opens a file or a socket. Spike 2.4 has to confirm this on 0.0.30.

## Spikes
Each one records its answer in `docs/findings.md` with a runnable snippet. If TLS fallback or the UI spike fails, stop and ask the owner, because those were the owner's decisions.

## Test layers
- `dev-workflow`, `step-conformance`: Node's own test runner, because these test scripts rather than Blood code. Their titles are `[<capability>] <scenario>`, and trace accepts them in place of Gherkin.
- `privacy`: acceptance, plus a container test for outbound traffic.

## Risks
- **Blood is pre-alpha.** The version is pinned, and upgrades are their own tasks.
- **Haemoglobin 0.1.0 is not released.** We pin commit 05fc304 of its `main`, which supports Blood 0.0.30, and build `haemo` in the image.
- **The Jev key expires.** A missing key only blocks new or changed steps. The offline check still works.
