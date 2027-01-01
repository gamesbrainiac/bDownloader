@queue
Feature: Speed limit

  Scenario: Speed stays within the limit
    Given a limit of 1 MiB per second and 3 running downloads
    When 30 seconds pass
    Then no more than 31 MiB were received in total

  Scenario: Limit changes while running
    When the user changes the limit during a download
    Then it applies within 2 seconds, without a new connection

  Scenario: No limit
    When the limit is 0
    Then downloads are not slowed
