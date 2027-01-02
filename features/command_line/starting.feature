@command-line
Feature: Starting everything

  Scenario: Start right after adding
    Given a running app whose link grabber is empty
    When the user runs `bdownloader add https://files.test/a.zip`, and then `bdownloader start` before the link is checked
    Then the link is in the download list, and no longer in the link grabber
    And the last command says that it started 1 download

  Scenario: A package that asks for another folder
    Given the package `Holiday` in the link grabber, which asks for a folder outside the download folder
    When the user runs `bdownloader start`
    Then the package is still in the link grabber, and still asks for that folder
    And the command says that 1 package waits for the user's answer in the window, and names `Holiday`
