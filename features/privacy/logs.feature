@privacy
Feature: Logs stay private

  Scenario: Link with a token
    When a download of "https://files.test/a.zip?token=abc" is logged
    Then the log has "https://files.test/a.zip" and not "abc"
