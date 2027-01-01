@desktop-app
Feature: Downloads view

  Scenario: Running download
    Given a download at 50 of 100 MiB with 10 MiB per second
    When the view is shown
    Then it has 50%, 10 MiB/s and 5 seconds left

  Scenario: Package sums up its files
    Given a package with one finished file and one at half, both of 100 MiB
    When it is closed
    Then its row shows 75%

  Scenario: Failed download
    When a download has failed
    Then its row shows the reason and offers to try again

  Scenario: Empty list
    Given a list without downloads
    When the view is shown
    Then it says how to add the first link

  Scenario: Long list
    Given 10,000 downloads
    When the user scrolls
    Then only visible rows are drawn
