## ADDED Requirements

### Requirement: Commands
The app SHALL offer `add`, `list`, `start`, `pause` and `status`, each with `--json`.

#### Scenario: Add a link
- **GIVEN** a running app
- **WHEN** the user runs `bdownloader add https://files.test/a.zip`
- **THEN** the link is in the grabber, and the command exits 0

#### Scenario: List as JSON
- **WHEN** the user runs `bdownloader list --json`
- **THEN** the output is one JSON document with each download's ID, name, state and progress

#### Scenario: Unknown command
- **WHEN** the user runs `bdownloader fly`
- **THEN** it exits 2 and shows the commands

#### Scenario: No running app
- **GIVEN** the app is not running
- **WHEN** the user runs `bdownloader pause`
- **THEN** it exits 3 and says that the app is not running

### Requirement: Starting everything
`bdownloader start` without IDs SHALL do what **Start all** does in the link grabber, and then what it does in the download list. Links that are still being checked SHALL start too. A package that asks for a folder outside the download folder SHALL stay in the link grabber, and the command SHALL name it: it never agrees to anything for the user.

#### Scenario: Start right after adding
- **GIVEN** a running app whose link grabber is empty
- **WHEN** the user runs `bdownloader add https://files.test/a.zip`, and then `bdownloader start` before the link is checked
- **THEN** the link is in the download list, and no longer in the link grabber
- **AND** the last command says that it started 1 download

#### Scenario: A package that asks for another folder
- **GIVEN** the package `Holiday` in the link grabber, which asks for a folder outside the download folder
- **WHEN** the user runs `bdownloader start`
- **THEN** the package is still in the link grabber, and still asks for that folder
- **AND** the command says that 1 package waits for the user's answer in the window, and names `Holiday`

### Requirement: Only the same user
Commands SHALL be accepted only from the user who runs the app.

#### Scenario: Another user
- **GIVEN** an app that one user runs
- **WHEN** another user of the device runs `bdownloader list`
- **THEN** it gets nothing from that app
