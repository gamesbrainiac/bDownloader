@privacy
Feature: Logs stay private

  Scenario: Link with a token
    When a download of "https://files.test/a.zip?token=abc" is logged
    Then the log has "https://files.test/a.zip" and not "abc"

  Scenario: Delete everything
    Given app data and downloaded files on disk, one of them inside the data folder
    When the user chooses to delete all app data
    Then settings, history, logs, accounts and consents are removed, and downloaded files are kept
