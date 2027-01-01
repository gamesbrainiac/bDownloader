# Agent rules

Read `openspec/config.yaml` first. It has the owner's decisions and the workspace layout.

## Working a task

1. `export BOARDY_FILE="$PWD/bdownloader.board.md" BOARDY_AGENT=<your id>`
2. `boardy claim <ID>`, then `boardy show <ID>`. Take only tasks whose `x-model` is your model.
3. Read the change's `design.md` and the spec scenarios that the task names.
4. Write the failing scenario or test first. See it fail. Then implement.
5. Run the task's `verify` line, and the checks that exist so far.
6. `boardy done <ID>`. Run `boardy heartbeat <ID>` at least every 20 minutes before that.

## Checks

`scripts/verify --docker` runs every check; `scripts/verify` uses your own tools. `scripts/privacy-test`
runs on the host, and pre-push runs it with verify. `CONTRIBUTING.md` says how to add a scenario and what
a Jev score does not show. Verified platform facts are in `docs/findings.md`.

## Rules

- **Stay in your files.** Other agents work in this checkout at the same time. If you need a file
  that your task does not name, stop and report it.
- **Never weaken a check** to get it to pass: no lower limits, skips, wider lists or removed scenarios.
  Fix the code or report the blocker.
- **Never reword a step until Jev likes it.** Change the code, or make the step say what is checked.
- **A step does what it says, all of it, and nothing else.** A Given sets up and checks that state, a When
  does one thing the user or the world does, and a Then checks every part of its sentence. Do not prepare the
  next step's comparison in a When. Write this for a reader who sees only the step, its function and the
  helpers it calls: Jev is such a reader. No comment or name only to raise a score.
- **Do not guess Blood.** Follow `.claude/skills/blood`, and use `blood guide`, `blood show --docs`
  and `blood map --sig`. Finish with `blood check` and `blood lint`.
- **Never copy or read JDownloader's source code.** It is GPL, and this project is MIT.
- **No secrets** in files, output, board logs or messages. The Jev key is only ever read from
  `TYPESAFE_API_KEY`.
- **Exact versions only**, with checksums for downloads and 40-character commits for actions.
- **Do not commit, push or tag.** The orchestrator does.
- **Report honestly.** Say what you ran, what it printed, and what you did not check.
