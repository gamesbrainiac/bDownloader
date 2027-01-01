@desktop-app
Feature: Keyboard and readability

  Scenario: Keyboard only
    When the user opens every view, and goes round its controls with the Tab key
    Then each control gets the focus once, in reading order, and the focus is visible

  Scenario: Move a link by keyboard
    Given the packages `one` and `two` with one link each
    When the user moves the first link to the package `two` with the keys Tab, Down and Enter
    Then only the package `two` is left, and it has both links

  Scenario: State without colour
    When a download is running, paused, finished or failed
    Then each has its own word or symbol

  Scenario: Names for screen readers
    When a view is drawn
    Then each control has a name and a role
