@desktop-app
Feature: Keyboard and readability

  Scenario: Keyboard only
    When the user presses Tab repeatedly in any view
    Then each control gets the focus once, in reading order, and the focus is visible

  Scenario: State without colour
    When a download is running, paused, finished or failed
    Then each has its own word or symbol

  Scenario: Names for screen readers
    When a view is drawn
    Then each control has a name and a role
