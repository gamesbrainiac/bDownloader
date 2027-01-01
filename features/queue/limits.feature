@queue
Feature: Limits

  Scenario: Total limit
    Given a limit of 3 downloads at once and 5 waiting
    When the queue starts
    Then 3 run and 2 wait

  Scenario: Limit for one host
    Given a limit of 1 for `files.test`
    When the queue has two files from `files.test` and one from `other.test`
    Then one from each host runs

  Scenario: Free place is filled
    Given 3 running downloads and 2 waiting
    When one finishes
    Then the next waiting one starts

  Scenario: Failure does not block the queue
    When a download fails for good
    Then the next download in the list starts
