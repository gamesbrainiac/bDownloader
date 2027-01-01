## ADDED Requirements

### Requirement: Reading jobs
The app SHALL read `.crawljob` files that appear in the watch folder, in the properties and JSON forms.

#### Scenario: Properties job
- **WHEN** a file with `text=https://files.test/a.zip` and `packageName=Work` appears
- **THEN** the grabber has the link in a package called `Work`

#### Scenario: JSON job
- **WHEN** a file with a JSON list of two jobs appears
- **THEN** both jobs are in the grabber

#### Scenario: Automatic start in a job
- **WHEN** a job has `autoStart=TRUE`
- **THEN** its downloads start after the check

#### Scenario: Job is read once
- **WHEN** a job was read
- **AND** the app starts again and looks at the folder for 10 seconds
- **THEN** the job file is in the `added` folder
- **AND** the job was read once

#### Scenario: File is still being written
- **GIVEN** a job file that is still growing
- **WHEN** the app sees it
- **THEN** it waits until the file is complete

### Requirement: Problems with jobs
A job that cannot be used fully SHALL be reported, and SHALL NOT affect other jobs.

#### Scenario: Unreadable job
- **GIVEN** a broken job file and a good one
- **WHEN** both are read
- **THEN** the good one is added, and the broken one stays with a message

#### Scenario: Unsupported field
- **WHEN** a job has a field that bDownloader does not support
- **THEN** the job is added, and the message names the field

#### Scenario: Target outside the allowed folders
- **WHEN** a job has a `downloadFolder` outside the download folder
- **THEN** the job waits in the grabber until the user agrees to the folder
