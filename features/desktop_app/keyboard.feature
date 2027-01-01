@desktop-app
Feature: Keyboard and readability

  Scenario: Keyboard only
    When the user opens every view, and goes round its controls with the Tab key
    Then each control gets the focus once, in reading order, and the focus is visible

  Scenario: Move a link by keyboard
    Given two packages with one link each
    When the user moves the first link to the other package with the keyboard alone
    Then both links are in the other package

  Scenario: State without colour
    When a download is running, paused, finished or failed
    Then each has its own word or symbol

  Scenario: Names for screen readers
    When a view is drawn
    Then each control has a name and a role
