@settings
Feature: Click'n'Load at first start

  Scenario: Click'n'Load at first start
    Given a new installation
    When the app starts for the first time
    Then it asks whether web pages may send links, and does not listen before the answer
