@jdownloader-import
Feature: Finding and reading

  Scenario: Usual place
    Given JDownloader in its usual folder
    When the import looks for a JDownloader folder
    Then that folder is suggested

  Scenario: Folder is not changed
    When an import was done
    Then every file in the JDownloader folder is as it was

  Scenario: Not a JDownloader folder
    When the user chooses another folder
    Then the app says what it looked for and did not find

  Scenario: JDownloader is running
    Given a running JDownloader
    When the user starts an import
    Then the app asks to close it first, because its files may be incomplete
