## ADDED Requirements

### Requirement: State survives a restart
The list, progress and settings SHALL be the same after the app closes and starts again.

#### Scenario: Normal restart
- **GIVEN** a list with finished, paused and waiting downloads
- **WHEN** the app restarts
- **THEN** each has the same place, state and progress

#### Scenario: App is killed
- **GIVEN** a running download with 400 bytes saved and 300 more received
- **WHEN** the app is killed and starts again
- **THEN** the download has the 400 bytes that were saved
- **WHEN** it continues until it is finished
- **THEN** the finished file is identical to the server's

#### Scenario: Progress is never ahead of the data
- **WHEN** the app is killed at any moment
- **THEN** the saved progress covers only data that is on the disk

#### Scenario: Settings after a restart
- **GIVEN** a user who changed the number of downloads at once
- **WHEN** the app restarts
- **THEN** the number of downloads at once is the user's, and every other setting has its first value

### Requirement: Damaged state
Damaged state SHALL NOT stop the app from starting or cause data to be lost silently. If a setting is lost, the app SHALL NOT send anything until the user has read the message about it and starts downloads, or sets a proxy. Otherwise it could go around a proxy that was lost.

#### Scenario: Damaged file
- **GIVEN** a state file that is cut off
- **WHEN** the app starts
- **THEN** it uses the previous copy and tells the user

#### Scenario: Both copies damaged
- **GIVEN** a state file and a previous copy that are both damaged
- **WHEN** the app starts
- **THEN** it starts with an empty list, keeps the damaged files and says where they are

#### Scenario: Damaged settings
- **GIVEN** settings with a proxy, and both copies of them are damaged
- **WHEN** the app starts
- **THEN** the user is told that a proxy may be lost, and that nothing is sent until they start

#### Scenario: One setting that cannot be read
- **GIVEN** settings with a proxy and a number of retries that is not a number
- **WHEN** the app starts
- **THEN** the proxy is kept, and the retries have their first value
- **AND** the user is told that the retries could not be read

#### Scenario: State from a newer version
- **GIVEN** state written by a newer version of the app
- **WHEN** the app starts
- **THEN** it refuses to change it and says which version is needed

### Requirement: One app at a time
Only one running app SHALL use a state folder.

#### Scenario: Second start
- **GIVEN** a running app
- **WHEN** it is started again with a link
- **THEN** the link goes to the running app, and the second one exits

#### Scenario: Lock left by a crash
- **GIVEN** a lock whose process no longer exists
- **WHEN** the app starts
- **THEN** it starts normally
