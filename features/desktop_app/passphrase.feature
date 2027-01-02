@desktop-app
Feature: Passphrase for saved logins

  Scenario: Passphrase asked at the start
    When the app starts with locked accounts
    Then a dialog asks for the passphrase, with the keyboard in its field

  Scenario: Passphrase put off
    Given the dialog that asks for the passphrase
    When the user presses `Later`
    Then the dialog is gone
    And the window shows the text `Accounts are locked`
    And the button `Unlock accounts` opens the dialog again

  Scenario: Wrong passphrase
    Given the dialog that asks for the passphrase
    When the user enters a wrong one
    Then the dialog says that the passphrase is wrong
    And the accounts are still locked

  Scenario: Setting a passphrase
    When the user types the new passphrase `open sesame` twice and saves it
    Then the saved logins are encrypted with `open sesame`
    And the window does not show `open sesame`

  Scenario: Typing mistake in a new passphrase
    When the user types `open sesame` and then `open sesam` as the new passphrase
    Then the dialog says that the two were not the same
    And no passphrase is set

  Scenario: Changing the passphrase
    Given unlocked accounts with the passphrase `open sesame`
    When the user enters `open sesame` and twice the new passphrase `open barley`
    Then the saved logins are encrypted with `open barley`

  Scenario: Removing without knowing the passphrase
    Given unlocked accounts with the passphrase `open sesame`
    When the user tries to remove the passphrase with `open sesam`
    Then the dialog to remove it says that the passphrase is wrong
    And the saved logins are encrypted with `open sesame`

  Scenario: Forgotten passphrase
    Given the dialog that asks for the passphrase
    When the user says that they forgot it
    Then the dialog warns that the saved logins will be lost
    And no saved login is deleted, and the accounts are still locked
