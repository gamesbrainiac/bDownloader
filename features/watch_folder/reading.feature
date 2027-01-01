@watch-folder
Feature: Reading jobs

  Scenario: Properties job
    When a file with `text=https://files.test/a.zip` and `packageName=Work` appears
    Then the grabber has the link in a package called `Work`

  Scenario: JSON job
    When a file with a JSON list of two jobs appears
    Then both jobs are in the grabber

  Scenario: Automatic start in a job
    When a job has `autoStart=TRUE`
    Then its downloads start after the check

  Scenario: Job is read once
    When a job was read
    Then its file is in the `added` folder and is not read again after a restart

  Scenario: File is still being written
    Given a job file that is still growing
    When the app sees it
    Then it waits until the file is complete
