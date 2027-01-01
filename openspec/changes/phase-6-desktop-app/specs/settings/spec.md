## ADDED Requirements

### Requirement: Settings
The user SHALL be able to change folders, limits, speed, proxy, file name rules, unpacking, Click'n'Load, the watch folder and clipboard watching.

#### Scenario: Change applies at once
- **WHEN** the user changes the limit for downloads at once from 3 to 5
- **THEN** two more waiting downloads start

#### Scenario: Value out of range
- **WHEN** the user enters 0 for downloads at once
- **THEN** it is not accepted, and the allowed range is shown

#### Scenario: Folder that cannot be used
- **WHEN** the user enters a folder that cannot be written to
- **THEN** it is not accepted, and the reason is shown

#### Scenario: Back to the default
- **WHEN** the user resets a setting
- **THEN** it has its first value, and other settings stay

#### Scenario: Proxy password
- **WHEN** the user enters a proxy with a password
- **THEN** the password is stored with the credentials and not with the settings

### Requirement: Private defaults
Settings that read or send more than a download needs SHALL be off at first.

#### Scenario: First settings
- **GIVEN** a new installation
- **WHEN** the settings are shown
- **THEN** clipboard watching, the watch folder and every consent are off

#### Scenario: Click'n'Load at first start
- **GIVEN** a new installation
- **WHEN** the app starts for the first time
- **THEN** it asks whether web pages may send links, and does not listen before the answer
