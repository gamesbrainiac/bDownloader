## ADDED Requirements

### Requirement: Settings
The user SHALL be able to change folders, limits, speed, proxy, file name rules, unpacking, Click'n'Load, the watch folder and clipboard watching.

#### Scenario: Change applies at once
- **GIVEN** an app with 3 running and 3 waiting downloads
- **WHEN** the user changes the limit for downloads at once from 3 to 5
- **THEN** 5 downloads run, and 1 waits

#### Scenario: Value out of range
- **WHEN** the user enters 0 for downloads at once
- **THEN** it is not accepted, and the allowed range is shown

#### Scenario: Folder that cannot be used
- **WHEN** the user enters a folder that cannot be written to
- **THEN** it is not accepted, and the reason is shown

#### Scenario: Back to the default
- **GIVEN** a user who has changed some settings
- **WHEN** the user resets the connections per file
- **THEN** the connections per file are 4 again, and all other settings stay

#### Scenario: Proxy password
- **WHEN** the user enters a proxy with a password
- **THEN** the password is stored with the credentials and not with the settings

#### Scenario: Archive passwords are not encrypted
- **WHEN** the user opens the list of archive passwords
- **THEN** the page has a field for a new archive password
- **AND** the window shows the text `Saved on this computer without encryption. Do not use passwords of accounts here.`

### Requirement: Private defaults
Settings that read or send more than a download needs SHALL be off at first.

#### Scenario: First settings
- **GIVEN** a new installation
- **WHEN** the settings are shown
- **THEN** clipboard watching, the watch folder and every consent are off

#### Scenario: Click'n'Load is off until it is turned on
- **GIVEN** a new installation
- **WHEN** the app starts for the first time
- **THEN** it does not ask about web pages, and does not listen for them

#### Scenario: Turning Click'n'Load on asks first
- **GIVEN** a new installation whose settings are shown
- **WHEN** the user turns on taking links from web pages
- **THEN** the window asks whether web pages may send links, and the app does not listen before the answer
