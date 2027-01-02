## ADDED Requirements

### Requirement: Managing accounts
The user SHALL be able to add, check, disable and remove accounts for each service.

#### Scenario: Valid account
- **WHEN** the user adds a valid account
- **THEN** it is listed with its type and expiry date

#### Scenario: Wrong password
- **WHEN** the user adds an account with a wrong password
- **THEN** it is not saved, and the service's reason is shown

#### Scenario: Service not reachable
- **WHEN** the user adds an account, and the service does not answer
- **THEN** it is not called invalid, and the user can try again

#### Scenario: Removed account
- **GIVEN** an account whose credentials are on the device
- **WHEN** the user removes it
- **THEN** its credentials are deleted from the device

### Requirement: Using accounts
Downloads SHALL use a working account for their host if there is one.

#### Scenario: Premium account is used
- **GIVEN** a premium account for `fakehost.test`
- **WHEN** a file from it is downloaded
- **THEN** there is no wait and no captcha

#### Scenario: Two accounts
- **GIVEN** two accounts for one host, the first of which has no traffic left
- **WHEN** a file is downloaded
- **THEN** the second account is used

#### Scenario: Account expired
- **GIVEN** an expired account
- **WHEN** a file is downloaded
- **THEN** the user is told once, and the download goes on as a free one if the host allows that

#### Scenario: Session ended
- **GIVEN** an account whose session has ended
- **WHEN** a file is downloaded
- **THEN** the app signs in again once and goes on

#### Scenario: Repeated sign-in failure
- **WHEN** signing in fails twice in a row
- **THEN** the account is paused, so that the service does not lock it

### Requirement: Credentials are protected
Credentials SHALL be stored in the system's keychain, or in a file that only the user can read, and SHALL NOT appear anywhere else.

#### Scenario: Keychain on macOS
- **WHEN** an account is added on macOS
- **THEN** its credentials are in the Keychain and not in the app's files

#### Scenario: File on Linux
- **WHEN** an account is added on Linux
- **THEN** its credentials are in a file with mode 0600, and the app says how they are stored

#### Scenario: Passphrase
- **GIVEN** a passphrase for stored credentials
- **WHEN** the app starts
- **THEN** accounts are locked until the passphrase is entered

#### Scenario: Passphrase needed to change the protection
- **GIVEN** unlocked accounts with the passphrase `open sesame`
- **WHEN** someone tries to change and to remove the passphrase with a wrong one
- **THEN** both are refused
- **AND** the saved logins are still encrypted with `open sesame`

#### Scenario: Locked accounts hold up only what needs them
- **GIVEN** locked accounts, one of which is for `fakehost.test`
- **WHEN** the app looks for a file of `fakehost.test` and for one of `other.test`
- **THEN** the file of `fakehost.test` has to wait for the passphrase
- **AND** the file of `other.test` does not have to wait

#### Scenario: Unlocked accounts are used again
- **GIVEN** a file that has to wait because the accounts are locked
- **WHEN** the user enters the right passphrase
- **THEN** the file is downloaded with the account

#### Scenario: File open to others
- **GIVEN** a credentials file that other users can read
- **WHEN** the app starts
- **THEN** it makes the file private again and tells the user

#### Scenario: Not in logs or state
- **GIVEN** an account with the password `hunter2`
- **WHEN** it is added, used and fails
- **THEN** the saved state has the download and the account, and does not have `hunter2`
- **AND** the user is told of the failure, and no message has `hunter2`
- **AND** the only file with `hunter2` is the credentials file
