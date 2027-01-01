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

### Requirement: Only the same user
Commands SHALL be accepted only from the user who runs the app.

#### Scenario: Another user
- **GIVEN** an app that one user runs
- **WHEN** another user of the device runs `bdownloader list`
- **THEN** it gets nothing from that app
