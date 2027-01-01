@command-line
Feature: Only the same user

  Scenario: Another user
    Given an app that one user runs
    When another user of the device runs `bdownloader list`
    Then it gets nothing from that app
