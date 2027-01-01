@saved-state
Feature: One app at a time

  Scenario: Lock left by a crash
    Given a lock whose process no longer exists
    When the app starts
    Then it starts normally

  Scenario: Second start
    Given a running app
    When it is started again with a link
    Then the link goes to the running app, and the second one exits
