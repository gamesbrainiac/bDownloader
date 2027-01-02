## ADDED Requirements

### Requirement: Nothing is collected by default
bDownloader SHALL send no information about the user, their device or their downloads to anyone, unless the user has explicitly agreed to that specific use.

#### Scenario: First start
- **GIVEN** a new installation
- **WHEN** the app starts and stays idle
- **THEN** it makes no outbound requests

#### Scenario: No silent update check
- **GIVEN** a user who has not agreed to update checks
- **WHEN** the app starts
- **THEN** it does not look for a new version

#### Scenario: Crash
- **GIVEN** a user who has agreed to nothing
- **WHEN** the app crashes and starts again
- **THEN** the crash details stay in a local file, and nothing is sent

### Requirement: Explicit consent
Each optional use of data SHALL have its own consent, which is off by default and says what is sent, to whom and why.

#### Scenario: Consent is off by default
- **WHEN** a new consent is added to the app
- **THEN** it is off until the user turns it on

#### Scenario: Dismissed question
- **GIVEN** a consent question on screen
- **WHEN** the user closes it without choosing
- **THEN** it counts as no

#### Scenario: Consent taken back
- **GIVEN** a consent that is on
- **WHEN** the user turns it off
- **THEN** the next request that needs it is refused

#### Scenario: Changed purpose
- **GIVEN** a user who agreed to an earlier text
- **WHEN** a new version changes what is sent
- **THEN** the consent is off again until the user agrees to the new text

### Requirement: Every request has a reason
Each outbound request SHALL be tied to a link the user added, an account the user set up, or a consent that is on.

#### Scenario: Request for an added link
- **GIVEN** a link that the user added
- **WHEN** the app requests it
- **THEN** the request is allowed, and the activity list shows the host and the link it was for

#### Scenario: Request without consent
- **GIVEN** a request that needs a consent that is off
- **WHEN** the app tries to send it
- **THEN** it is refused before any connection is opened

#### Scenario: Reason that does not fit the address
- **GIVEN** a link that the user added
- **WHEN** the app gives it as the reason for a request to another host
- **THEN** it is refused before any connection is opened

#### Scenario: No identifying headers
- **WHEN** the app requests the link `https://files.test/a.zip`
- **THEN** the request goes to `https://files.test/a.zip`
- **AND** it has the headers `User-Agent: bDownloader`, `Accept: */*` and `Accept-Encoding: identity`, and no others

### Requirement: No log
The app SHALL write no log. Nothing that the running app writes to standard output, to standard error or to the crash file SHALL have a link, a password or a token. When it or a worker crashes, its memory SHALL NOT be written to a file, and on Linux no other program of the user SHALL be able to read its memory. Links SHALL be saved only in the download list and the link grabber, in files that only the user can read.

#### Scenario: Link with a token
- **WHEN** `https://files.test/a.zip?token=abc` is downloaded and the app saves its data
- **THEN** of the saved files, only the download list has `abc`
- **AND** the privacy view names `https://files.test/a.zip`, and not `abc`

### Requirement: Deleting all app data
The app SHALL delete all data that it keeps on the device when the user asks for it, and SHALL NOT delete files of the user.

#### Scenario: Delete everything
- **GIVEN** app data and downloaded files on disk, one of them inside the data folder
- **WHEN** the user chooses to delete all app data
- **THEN** only the downloaded file is left in the data folder, and all downloaded files are kept

#### Scenario: Unfinished downloads
- **GIVEN** an unfinished download next to a file of the user
- **WHEN** the user chooses to delete all app data
- **THEN** its `.part` file is removed, and the file of the user is kept

#### Scenario: Plugins are deleted too
- **GIVEN** an installed plugin
- **WHEN** the user chooses to delete all app data
- **THEN** its file and the list of plugins are removed

#### Scenario: Download folder behind a link
- **GIVEN** a download folder that is a link to a folder inside the data folder
- **WHEN** the user chooses to delete all app data
- **THEN** the downloaded files in it are kept

#### Scenario: Link that leads out of the data folder
- **GIVEN** a link in the data folder to a folder with files of the user
- **WHEN** the user chooses to delete all app data
- **THEN** the link is removed, and the files that it leads to are kept

#### Scenario: Download folder that cannot be found
- **GIVEN** the download folder `/media/disk/films` on a disk that is not connected
- **AND** an unfinished download in the user's `Downloads` folder
- **WHEN** the user chooses to delete all app data
- **THEN** nothing is deleted
- **AND** the message names the folder `/media/disk/films`

#### Scenario: Wrong data folder
- **GIVEN** an app whose data folder is set to the user's home folder
- **WHEN** the user chooses to delete all app data
- **THEN** nothing is deleted, and the user is told so

#### Scenario: Credentials in the system's store
- **GIVEN** an account whose password is in the system's store
- **WHEN** the user chooses to delete all app data
- **THEN** the password is deleted from the system's store

#### Scenario: System's store refuses
- **GIVEN** an account whose password the system's store does not delete
- **WHEN** the user chooses to delete all app data
- **THEN** the user is told that the password is still there, and the other app data is kept

#### Scenario: Killed while deleting
- **GIVEN** an app that was killed while it deleted all app data
- **WHEN** the app starts again
- **THEN** the rest is removed, and downloaded files are kept
