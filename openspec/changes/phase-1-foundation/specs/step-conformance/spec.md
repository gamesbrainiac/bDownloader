## ADDED Requirements

### Requirement: Steps match their code
Each pair of a Gherkin step and its function SHALL have a Jev probability above 0.5.

#### Scenario: Matching step
- **GIVEN** a pair that Jev scores 0.92
- **WHEN** the conformance check runs
- **THEN** the pair passes

#### Scenario: Step that does not match
- **GIVEN** a pair that Jev scores 0.02
- **WHEN** the conformance check runs
- **THEN** it exits 1 and shows the step, the function, its place and the score

#### Scenario: Score on the limit
- **GIVEN** a pair that Jev scores exactly 0.5
- **WHEN** the conformance check runs
- **THEN** the pair fails

#### Scenario: All failures are shown
- **GIVEN** three pairs that fail
- **WHEN** the conformance check runs
- **THEN** all three are listed, lowest score first

### Requirement: Only changes are sent
The check SHALL send Jev only pairs whose step, code or question changed.

#### Scenario: Nothing changed
- **GIVEN** a report that covers every pair
- **WHEN** the conformance check runs
- **THEN** it sends no requests and passes

#### Scenario: Step code changed
- **GIVEN** a report that covers every pair
- **WHEN** the body of one step function changes
- **THEN** only pairs that use that function are sent

#### Scenario: Helper changed
- **GIVEN** a step function that calls a helper in the same file
- **WHEN** the helper changes
- **THEN** the pairs that use that step function are sent again

#### Scenario: Removed step
- **GIVEN** a report entry for a step that no longer exists
- **WHEN** the conformance check updates the report
- **THEN** the entry is removed

### Requirement: Offline check
With `--offline` the check SHALL use only the report, and SHALL fail if a pair is missing from it.

#### Scenario: Complete report offline
- **GIVEN** a report that covers every pair, and no API key
- **WHEN** the check runs with `--offline`
- **THEN** it passes without using the network

#### Scenario: Missing pair offline
- **GIVEN** a changed step that the report does not cover
- **WHEN** the check runs with `--offline`
- **THEN** it exits 1 and says which command updates the report

#### Scenario: Edited score
- **GIVEN** a report entry with a score of 0.4
- **WHEN** the check runs with `--offline`
- **THEN** it exits 1

### Requirement: Failures are not answers
A failed call to Jev SHALL be reported as an error, and never as a pass or a low score.

#### Scenario: Missing key
- **GIVEN** pairs to send and no `TYPESAFE_API_KEY`
- **WHEN** the conformance check runs
- **THEN** it exits 2 and names the variable

#### Scenario: Rejected key
- **GIVEN** an API that answers 401
- **WHEN** the conformance check runs
- **THEN** it exits 2, says the key was rejected, and does not show the key

#### Scenario: Rate limit
- **GIVEN** an API that answers 429 and then succeeds
- **WHEN** the conformance check runs
- **THEN** it waits as the answer asks, tries again and passes

#### Scenario: Service down
- **GIVEN** an API that keeps answering 503
- **WHEN** the conformance check runs
- **THEN** it exits 2 and leaves the report's earlier entries as they were
