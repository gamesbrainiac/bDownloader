@desktop-app
Feature: Downloads view

  Scenario: Start over with something downloaded
    Given a download at 50 of 100 MiB
    When the user starts it over
    Then the app asks first
    And it says that 50 MiB would be thrown away

  Scenario: Start over with nothing downloaded
    Given a paused download without any bytes
    When the user starts it over
    Then it starts without a question

  Scenario: Remove an unfinished download
    Given a download at 50 of 100 MiB
    When the user removes it
    Then the app asks first
    And it says that 50 MiB would be thrown away

  Scenario: Remove a finished download
    Given a finished download
    When the user removes it
    Then it is gone from the list without a question
    And the app says that the file stays in `/downloads`

  Scenario: Remove with the keyboard
    Given a picked download without any bytes
    When the user presses Delete
    Then it is gone from the list without a question

  Scenario: Clear finished downloads
    Given a finished and a running download
    When the user clears the finished ones
    Then only the running one is in the list

  Scenario: Nothing to clear
    Given a list without finished downloads
    When the user opens the downloads
    Then it has no button to clear finished ones

  Scenario: Open the folder
    Given a package whose folder is `/films`
    When the user opens the folder of the package
    Then the desktop is asked to open `/films`

  Scenario: Disable a waiting download
    Given a waiting download
    When the user disables it
    Then its row says that it is disabled

  Scenario: Enable a disabled download
    Given a disabled download
    When the user enables it
    Then its row says that it is waiting
