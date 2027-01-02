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
    Then it is not in the grabber, in the saved state or in what the user is told

  Scenario: Local address from the clipboard
    Given clipboard watching is on
    When the user copies a link to a private address
    Then nothing is sent to that address, and the link says why it was not checked
