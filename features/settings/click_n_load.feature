@settings
Feature: Click'n'Load only after a question

  Scenario: Click'n'Load is off until it is turned on
    Given a new installation
    When the app starts for the first time
    Then it does not ask about web pages, and does not listen for them

  Scenario: Turning Click'n'Load on asks first
    Given a new installation whose settings are shown
    When the user turns on taking links from web pages
    Then the window asks whether web pages may send links, and the app does not listen before the answer
