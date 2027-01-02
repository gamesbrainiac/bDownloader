@desktop-app
Feature: Downloads view

  Scenario: Running download
    Given a download at 50 of 100 MiB with 10 MiB per second
    When the user opens the downloads
    Then the download's row has 50%, 10 MiB/s and 5 seconds left

  Scenario: Package sums up its files
    Given a package of two files of 100 MiB, one finished and one with 50 MiB downloaded
    When the user closes the package
    Then its row shows 75%

  Scenario: Failed download
    When a download has failed
    Then its row shows the reason and offers to try again

  Scenario: Empty list
    Given an app without downloads
    When the user opens the downloads
    Then it says how to add the first link

  Scenario: Long list
    Given 10,000 downloads
    When the user scrolls
    Then only visible rows are drawn
