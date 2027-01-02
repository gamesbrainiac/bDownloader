@privacy
Feature: No log

  Scenario: Link with a token
    When "https://files.test/a.zip?token=abc" is downloaded and the app saves its data
    Then of the saved files, only the download list has "abc"
    And the privacy view names "https://files.test/a.zip", and not "abc"
