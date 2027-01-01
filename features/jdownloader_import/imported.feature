@jdownloader-import
Feature: What is imported

  Scenario: Download list
    Given a list with 2 packages and 5 links
    When it is imported
    Then both packages have the same names, folders, order and links

  Scenario: Finished downloads
    Given a finished download in the list
    When it is imported
    Then it is marked as finished and not downloaded again

  Scenario: Half-finished download
    Given a half-finished download
    When it is imported
    Then it starts again from the beginning, and the app says so before the import

  Scenario: Nothing starts by itself
    Given automatic start is on, and JDownloader has an unfinished download and a link in its link grabber
    When they are imported
    Then both wait in the list until the user starts them

  Scenario: Settings
    Given a download folder, a speed limit and a limit of 5 downloads at once
    When they are imported
    Then bDownloader has the same values

  Scenario: Accounts
    Given a JDownloader folder with an account file
    When the import is shown
    Then it says that accounts are not imported and have to be added again
    And the account file was not opened
