@transfers
Feature: Retries
  Temporary failures are retried with growing waits, and permanent failures are not retried.

  Scenario: Connection lost
    Given a connection that drops in the middle of a segment
    When the engine retries
    Then it continues from the last saved byte

  Scenario: Server asks for a wait
    Given an answer 503
    And the answer has the header `Retry-After: 30`
    When the engine retries
    Then it waits 30 seconds first

  Scenario: File not found
    Given an answer 404
    When the download starts
    Then it fails at once with `not found`

  Scenario: Retries run out
    Given a limit of 5 retries
    When a server keeps failing
    Then the download fails after 5 retries and shows the last error

  Scenario: Progress between interruptions
    Given a limit of 5 retries
    When the connection of an 80 MiB download drops 8 times, each after 9 MiB more
    Then the download finishes, and the file is identical to the server's
