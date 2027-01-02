# Contributing

## Set up
You need Linux or macOS with Git, Docker and Node 22. The checks run in a pinned image, so you do not
need Blood to run them.

```sh
scripts/install-hooks    # once for each checkout
scripts/docker-build     # builds the image; the checks also build it if it is missing
```

To work without Docker, install the versions named in [openspec/config.yaml](openspec/config.yaml).

## Run the checks
| Command | What it does |
|---|---|
| `scripts/verify --docker` | Every check in the image. Stops at the first failure and names it. |
| `scripts/verify` | The same with your own tools |
| `scripts/verify --list` | Names the checks |
| `scripts/privacy-test` | Runs programs in containers with no route out and records what they try to send. Runs on your machine, not in the image. |
| `scripts/website-test` | The website's scenarios in a real browser, in a pinned image. Needs npm. |
| `scripts/side-test` | Plugins made from the template, plugins that misbehave, deleting all app data on a real disk, the command line's socket with two users, every command of the user guide, and the plugin tutorial from start to end. If `packaging/`, `apps/` or `package.lock` differ from `origin/main`, also `scripts/package-test`: it builds the release, installs its Linux packages in empty containers and downloads a file with each, which takes several minutes more. Runs on your machine, in containers. |

`docker/premium_live/run` tries the Premiumize and TorBox plugins with your own account and key. Nothing runs it
but you; read the top of the file first.

The hooks run them for you. A commit checks secrets, formatting, lint (if `blood` is installed) and the
message, which is a [Conventional Commit](https://www.conventionalcommits.org/). A push runs
`scripts/verify --docker`, `scripts/privacy-test`, `scripts/website-test`, `scripts/side-test` and `third_party/blood-ui/apply --check`
(nobody edited our copy of Blood's `ui` by hand) at the same time, and all must pass. They check your working
tree, including changes you have not committed.

CI runs `scripts/verify --docker` once for a pull request to `main`, unless only documentation changed.
It does not run the privacy test. A change to `site/` on `main` is tested in the browser and then published.

The privacy test only covers stand-in programs until the app exists.

## Add a scenario
Every spec scenario has exactly one test with the same name and capability.

1. Write the scenario in `openspec/changes/<change>/specs/<capability>/spec.md`.
2. Write a Gherkin scenario with the same name in `features/<capability>/`, with the Feature tagged
   `@<capability>`.
3. Write the step functions in `steps/<suite>/`, each with its `/// @given`, `/// @when` or `/// @then`
   line. A suite is the capability with `_` for `-`; a new one needs an entry in `haemo.toml`.
4. Run `haemo test --suite <suite>` and **see it fail**. Then implement until it passes. Commit the
   files that it writes in `haemo_gen/`.
5. Run `scripts/conformance` (see below) and commit `conformance/report.json`.

`dev-workflow` and `step-conformance` test scripts, not Blood code. Their tests are in `tools/tests/`,
titled `[<capability>] <scenario>`.

`node tools/trace.mjs --verbose` lists scenarios without a test. That is allowed while a phase is
open. Closing a phase adds its change to `STRICT` in `tools/verify-checks.mjs`.

A step does what its sentence says, all of it and nothing else: a Given sets up and checks that state,
a When does one action, and a Then checks every part of the sentence.

## Jev: what it shows and what it does not
`scripts/conformance` asks Jev, a yes/no model, one question for each pair of a step and its function:
does the code set up, do or check what the step says? A pair passes above 0.5; exactly 0.5 fails.

Only new or changed pairs are sent: the step's text, the step's source, and the documentation and
signatures of the app's functions that it calls. This needs `TYPESAFE_API_KEY`
in your environment. Never put the key in a file. `scripts/verify` runs the check offline against
`conformance/report.json`, with no key and no network. The report does not say who judged it, so a
reviewer must look at changes to it.

**A pass is weak evidence.** Measured on 69 correct steps and 43 deliberately broken ones from four suites:

| Limit | Correct steps that pass | Broken ones caught |
|---|---|---|
| 0.7 | 55 | 38 |
| 0.5 | 62 | 32 |

The owner chose 0.5, so Jev missed 11 of the 43 broken steps. One broken step, a Then that looked at
waiting downloads instead of running ones, passed every time. In an earlier trial, one unchanged step
scored 0.75 in one run and 0.63 in another, and a right label hid a wrong value.

So seeing a scenario fail and review matter more than a score. Do not run the check again to get a
better score. When a pair fails, fix the code or make the step say what is really checked. Do not
reword a step until it passes.

More in the [phase 1 design](openspec/changes/phase-1-foundation/design.md).
