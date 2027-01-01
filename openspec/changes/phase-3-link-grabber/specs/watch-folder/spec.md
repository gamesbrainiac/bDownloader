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

### Requirement: Job files are not trusted
A job file SHALL NOT make the app contact an address of the user's own network, and the app SHALL NOT read as a job what it downloaded itself.

#### Scenario: Job with a local address
- **GIVEN** automatic start is on
- **WHEN** a job with `autoStart=TRUE` has a link to a private address
- **THEN** nothing is sent to that address, and the link waits and says why

#### Scenario: User starts a local link by hand
- **GIVEN** a link to a private address from a job
- **WHEN** the user starts it in the link grabber
- **THEN** the app downloads it

#### Scenario: User pastes a local link that waits
- **GIVEN** a link to a private address from a job
- **WHEN** the user pastes the link `http://192.168.1.1/file.bin`
- **THEN** it is checked and counts as the user's own

#### Scenario: Watch folder in the download folder
- **WHEN** the user sets a watch folder inside the download folder
- **THEN** it is refused with the reason

#### Scenario: Watch folder that is the download folder by another name
- **GIVEN** a watch folder that is a symbolic link to the download folder
- **WHEN** a job file appears there
- **THEN** it is not read, and the user is told why

#### Scenario: Downloaded job file
- **GIVEN** a package that downloads into the watch folder
- **WHEN** the app downloads a file named `x.crawljob`
- **THEN** the file is saved in the watch folder, and the link grabber stays empty
