## ADDED Requirements

### Requirement: Limits
The queue SHALL keep to the limits for downloads at once, in total and for each host.

#### Scenario: Total limit
- **GIVEN** a limit of 3 downloads at once and 5 waiting
- **WHEN** the queue starts
- **THEN** 3 run and 2 wait

#### Scenario: Limit for one host
- **GIVEN** a limit of 1 for `files.test`
- **WHEN** the queue has two files from `files.test` and one from `other.test`
- **THEN** one from each host runs

#### Scenario: Free place is filled
- **GIVEN** 3 running downloads and 2 waiting
- **WHEN** one finishes
- **THEN** the next waiting one starts

#### Scenario: Failure does not block the queue
- **WHEN** a download fails for good
- **THEN** the next download in the list starts

### Requirement: Order
Downloads SHALL start by priority, and then in the order of the list.

#### Scenario: Higher priority first
- **GIVEN** a waiting download with high priority at the end of the list
- **WHEN** the running download finishes
- **THEN** the one with high priority starts next

#### Scenario: User moves an item
- **WHEN** the user moves a waiting download to the top
- **THEN** it starts next among those with the same priority

#### Scenario: Force start
- **GIVEN** a full queue
- **WHEN** the user forces a download to start
- **THEN** it starts at once, in addition to the limit

### Requirement: Speed limit
The total speed SHALL stay within the limit, shared between running downloads.

#### Scenario: Speed stays within the limit
- **GIVEN** a limit of 1 MiB per second and 3 running downloads
- **WHEN** 30 seconds pass
- **THEN** no more than 31 MiB were received in total

#### Scenario: Limit changes while running
- **WHEN** the user changes the limit during a download
- **THEN** it applies within 2 seconds, without a new connection

#### Scenario: No limit
- **WHEN** the limit is 0
- **THEN** downloads are not slowed

### Requirement: Control
The user SHALL be able to start, pause, stop, skip and reset single downloads, packages and the whole queue.

#### Scenario: Pause everything
- **GIVEN** 3 running downloads
- **WHEN** the user pauses the queue
- **THEN** all 3 downloads are paused, and the waiting downloads still wait

#### Scenario: Disabled download
- **WHEN** the user disables a waiting download
- **THEN** the queue passes over it until it is enabled again

#### Scenario: Reset
- **GIVEN** a half-finished download
- **WHEN** the user resets it
- **THEN** its `.part` file is deleted and it waits from the start

#### Scenario: Stop after the current ones
- **WHEN** the user chooses to stop after the running downloads
- **THEN** they finish and no others start
