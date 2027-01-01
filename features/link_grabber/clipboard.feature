@link-grabber
Feature: Clipboard watching
  Clipboard watching is off until the user turns it on, and keeps only links.

  Scenario: Off by default
    Given a new installation
    When the user copies a link
    Then the app does not read the clipboard

  Scenario: Text without a link is forgotten
    Given clipboard watching is on
    When the user copies a password
    Then it is not in the grabber, the log or the saved state
