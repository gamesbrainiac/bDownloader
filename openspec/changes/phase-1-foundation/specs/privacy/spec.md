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
- **WHEN** the app requests a link
- **THEN** the request has no device name, user name or installation ID

### Requirement: Logs stay private
Logs SHALL stay on the device, and SHALL NOT contain passwords, tokens or the query part of links.

#### Scenario: Link with a token
- **WHEN** a download of `https://files.test/a.zip?token=abc` is logged
- **THEN** the log has `https://files.test/a.zip` and not `abc`

#### Scenario: Delete everything
- **GIVEN** app data and downloaded files on disk, one of them inside the data folder
- **WHEN** the user chooses to delete all app data
- **THEN** settings, history, logs, accounts and consents are removed, and downloaded files are kept
