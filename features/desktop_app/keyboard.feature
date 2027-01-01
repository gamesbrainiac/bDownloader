@desktop-app
Feature: Keyboard and readability

  Scenario: Keyboard only
    When the user opens every view in turn, and in each presses the Tab key once for each control and once more
    Then each control gets the focus once, in reading order, and the focus is visible

  Scenario: State without colour
    When a download is running, paused, finished or failed
    Then each has its own word or symbol

  Scenario: Names for screen readers
    When a view is drawn
    Then each control has a name and a role
