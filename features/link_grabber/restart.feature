@link-grabber
Feature: Links survive a restart
  The link grabber has the same packages and links after a restart as before it, whatever way they came in.

  Scenario: Links that wait
    Given a package of two links in the link grabber, with a name, a folder and a password
    When the app is started again
    Then the link grabber has the package with the same links, name, folder and password

  Scenario: Links of a web page
    Given a link that a web page sent
    When the app is started again
    Then the link still counts as one of that page

  Scenario: Links that the user removed
    Given a link that the user removed from the link grabber
    When the app is started again
    Then the link grabber does not have it
