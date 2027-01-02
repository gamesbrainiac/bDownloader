@privacy
Feature: No log

  Scenario: Link with a token
    When "https://files.test/a.zip?token=abc" is downloaded and the app saves its data
    Then only the saved download list has "abc"
    And the privacy view names "https://files.test/a.zip", and not "abc"
