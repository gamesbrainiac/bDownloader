@transfers
Feature: A slow disk does not hold up the network
  The app flushes what it has written from time to time, so that it survives a power cut. The download goes on
  in the meantime, up to a limit. Only flushed bytes count as saved.

  Scenario: Disk flushes slowly
    Given a disk whose flush ends only when the app stops writing
    When the app downloads a file of 40 MiB
    Then all 40 MiB are written before the first flush ends

  Scenario: Disk falls far behind
    Given a disk whose flush ends only when the app stops writing
    When the app downloads a file of 200 MiB
    Then the app waits for the disk once 127 to 128 MiB are written and not flushed
    And the app never counts a byte as saved before its flush has ended
