@command-line
Feature: Commands

  Scenario: Add a link
    Given a running app
    When the user runs `bdownloader add https://files.test/a.zip`
    Then the link is in the grabber, and the command exits 0

  Scenario: List as JSON
    When the user runs `bdownloader list --json`
    Then the output is one JSON document with each download's ID, name, state and progress

  Scenario: Unknown command
    When the user runs `bdownloader fly`
    Then it exits 2 and shows the commands

  Scenario: No running app
    Given the app is not running
    When the user runs `bdownloader pause`
    Then it exits 3 and says that the app is not running
