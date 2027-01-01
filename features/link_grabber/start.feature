@link-grabber
Feature: Starting downloads
  Links wait in the grabber until the user starts them, unless the user chose to start them automatically.

  Scenario: User starts a package
    When the user starts a package
    Then its files move to the download list in the same order

  Scenario: Automatic start
    Given automatic start is on
    When all links of a package are checked and online
    Then the package moves to the download list
