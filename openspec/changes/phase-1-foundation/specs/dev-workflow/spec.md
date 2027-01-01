## ADDED Requirements

### Requirement: One verify command
`./scripts/verify` SHALL run every check, stop at the first failure, and name the check that failed.

#### Scenario: Everything passes
- **GIVEN** a checkout with no problems
- **WHEN** verify runs
- **THEN** it exits 0 and lists each check it ran

#### Scenario: A check fails
- **GIVEN** a check that exits 1
- **WHEN** verify runs
- **THEN** it exits 1, names that check, and does not run the later ones

#### Scenario: Wrong Blood version
- **GIVEN** an installed Blood version other than the pinned one
- **WHEN** verify runs
- **THEN** it fails at `toolchain` and shows both versions

### Requirement: Verify in Docker
`./scripts/verify --docker` SHALL run the same checks in a pinned image, without needing Blood on the host.

#### Scenario: Same result in the container
- **WHEN** verify runs with `--docker`
- **THEN** it runs the same list of checks as it does without it

#### Scenario: Docker is not running
- **GIVEN** no Docker daemon
- **WHEN** verify runs with `--docker`
- **THEN** it exits 2 and says that Docker is not running

#### Scenario: Image inputs are pinned
- **WHEN** the image definition is checked
- **THEN** its base image has a digest, and every download has a version and a checksum

### Requirement: Traceability
Every spec scenario SHALL have exactly one test with the same name and capability.

#### Scenario: Scenario without a test
- **GIVEN** a spec scenario that no test names
- **WHEN** trace runs with that change marked strict
- **THEN** it fails and gives the capability and scenario

#### Scenario: Test without a scenario
- **GIVEN** a Gherkin scenario whose name is in no spec
- **WHEN** trace runs
- **THEN** it fails and gives the feature file and line

#### Scenario: Unfinished phase
- **GIVEN** an active change with untested scenarios
- **WHEN** trace runs without strict
- **THEN** it lists them and passes

#### Scenario: Duplicate scenario name
- **GIVEN** two scenarios with the same name in one capability
- **WHEN** trace runs
- **THEN** it fails and gives both places

### Requirement: Commit guardrails
Git hooks SHALL block commits that contain secrets, badly formatted code or a malformed message.

#### Scenario: Secret in a commit
- **GIVEN** a staged file with a TypeSafe API key
- **WHEN** the user commits
- **THEN** the commit is refused, and the message names the file and line without showing the key

#### Scenario: Malformed commit message
- **WHEN** the user commits with the message `stuff`
- **THEN** the commit is refused and the expected form is shown

#### Scenario: Unformatted code
- **GIVEN** a staged Blood file that is not formatted
- **WHEN** the user commits
- **THEN** the commit is refused and the file is named

### Requirement: Sparing CI
CI SHALL run one Linux job for a pull request to `main`. macOS, Windows and installers SHALL run only for release tags or by hand. The one workflow for a push to `main` SHALL be the website's, and only when the website changed.

#### Scenario: Branch push
- **WHEN** the workflow's triggers are checked
- **THEN** a push to a branch starts nothing, except that a change in `site/` on `main` publishes the website

#### Scenario: Pinned actions
- **WHEN** a workflow uses an action without a 40-character commit
- **THEN** the workflow check fails and names it

#### Scenario: Superseded run
- **WHEN** a pull request gets a newer commit
- **THEN** the workflow's settings cancel the older run

### Requirement: Limited package access
Every package SHALL declare its host access, and a check SHALL compare it with the allowed list.

#### Scenario: Package without declared access
- **GIVEN** a package that leaves out `caps`
- **WHEN** the access check runs
- **THEN** it fails and names the package

#### Scenario: Package with extra access
- **GIVEN** a plugin that declares `.Net`
- **WHEN** the access check runs
- **THEN** it fails and names the plugin and `.Net`
