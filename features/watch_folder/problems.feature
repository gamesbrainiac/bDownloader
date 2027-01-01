@watch-folder
Feature: Problems with jobs

  Scenario: Unreadable job
    Given a broken job file and a good one
    When both are read
    Then the good one is added, and the broken one stays with a message

  Scenario: Unsupported field
    When a job has a field that bDownloader does not support
    Then the job is added, and the message names the field

  Scenario: Target outside the allowed folders
    When a job has a `downloadFolder` outside the download folder
    Then the job waits in the grabber until the user agrees to the folder
