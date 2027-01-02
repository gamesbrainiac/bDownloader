@accounts
Feature: Credentials are protected
  Credentials are in the system's keychain, or in a file that only the user can read, and nowhere else.

  Scenario: Keychain on macOS
    When an account is added on macOS
    Then its credentials are in the Keychain and not in the app's files

  Scenario: File on Linux
    When an account is added on Linux
    Then its credentials are in a file with mode 0600, and the app says how they are stored

  Scenario: Passphrase
    Given a passphrase for stored credentials
    When the app starts
    Then accounts are locked until the passphrase is entered

  Scenario: Passphrase needed to change the protection
    Given unlocked accounts with the passphrase `open sesame`
    When someone tries to change and to remove the passphrase with a wrong one
    Then both are refused
    And the saved logins are still encrypted with `open sesame`

  Scenario: Locked accounts hold up only what needs them
    Given locked accounts, one of which is for `fakehost.test`
    When the app looks for a file of `fakehost.test` and for one of `other.test`
    Then the file of `fakehost.test` has to wait for the passphrase
    And the file of `other.test` does not have to wait

  Scenario: Unlocked accounts are used again
    Given a file that has to wait because the accounts are locked
    When the user enters the right passphrase
    Then the file is downloaded with the account

  Scenario: File open to others
    Given a credentials file that other users can read
    When the app starts
    Then it makes the file private again and tells the user

  Scenario: Not in logs or state
    Given an account with the password `hunter2`
    When it is added, used and fails
    Then the saved state has the download and the account, and does not have `hunter2`
    And the user is told of the failure, and no message has `hunter2`
    And the only file with `hunter2` is the credentials file
