@jdownloader-import
Feature: The user decides

  Scenario: Preview
    When a folder was read
    Then the app shows the number of packages and links, the settings, and everything it cannot import

  Scenario: Cancelled import
    When the user cancels at the preview
    Then bDownloader is as it was

  Scenario: Damaged list
    Given the newest list is damaged and an older one is not
    When the import reads the JDownloader folder
    Then the older one is used, and the preview says so

  Scenario: Imported twice
    Given a list that was imported before
    When it is imported again
    Then links that are already there are not added again
