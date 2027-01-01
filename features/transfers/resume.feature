@transfers
Feature: Resume
  A paused or interrupted download continues from its saved progress if the file on the server is
  unchanged.

  Scenario: Pause and continue
    Given a download that was paused at 60 MiB of 100 MiB
    When it continues
    Then at most 41 MiB more are requested, and the file is identical to the server's

  Scenario: File changed on the server
    Given a paused download
    When it continues and the server's `ETag` is different
    Then nothing old is mixed with new data, and the user is asked whether to start again

  Scenario: Partial file changed on disk
    Given a paused download whose `.part` file is now shorter than its progress
    When it continues
    Then the missing part is downloaded again

  Scenario: Server cannot resume
    Given a server without ranges
    When the user pauses the download
    Then the app first says that it will have to start again
