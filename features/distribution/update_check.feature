@distribution
Feature: Update check by choice

  Scenario: User agreed
    Given the consent for update checks is on
    When a newer version exists
    Then the app shows its number and a link

  Scenario: Check by hand
    Given the consent for update checks is off
    When the user presses the button to check now
    Then one check is made, and the consent stays off

  Scenario: What is sent
    When the app checks for a new version
    Then the request has no version, platform, ID or other detail about the user
