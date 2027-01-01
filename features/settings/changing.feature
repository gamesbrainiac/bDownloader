@settings
Feature: Changing

  Scenario: Change applies at once
    Given an app with 3 running and 3 waiting downloads
    When the user changes the limit for downloads at once from 3 to 5
    Then 5 downloads run, and 1 waits

  Scenario: Value out of range
    When the user enters 0 for downloads at once
    Then it is not accepted, and the allowed range is shown

  Scenario: Folder that cannot be used
    When the user enters a folder that cannot be written to
    Then it is not accepted, and the reason is shown

  Scenario: Back to the default
    Given a user who has changed some settings
    When the user resets the connections per file
    Then the connections per file are 4 again, and all other settings stay

  Scenario: Proxy password
    When the user enters a proxy with a password
    Then the password is stored with the credentials and not with the settings

  Scenario: Archive passwords are not encrypted
    When the user opens the list of archive passwords
    Then the page has a field for a new archive password
    And the window shows the text `Saved on this computer without encryption. Do not use passwords of accounts here.`
