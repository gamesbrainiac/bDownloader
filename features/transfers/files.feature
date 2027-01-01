@transfers
Feature: Correct files
  A finished download has exactly the bytes that the server offers, and only gets its final name
  when it is complete.

  Scenario: Simple download
    Given a server with a 10 MiB file
    When the download finishes
    Then the file is identical to the server's, and no `.part` file is left

  Scenario: Unfinished file is recognisable
    When a download is half done
    Then only `<name>.part` is in the folder

  Scenario: Empty file
    Given a server with an empty file
    When the download finishes
    Then an empty file with the right name exists

  Scenario: Server sends too little
    Given a server that closes the connection before the promised length
    When all retries are used
    Then the download has failed with `incomplete`, and the `.part` file is kept

  Scenario: Unknown size
    Given a server that does not say how long the file is
    When the file is downloaded
    Then one connection is used, and progress shows the bytes so far without a percentage

  Scenario: Length not confirmed
    Given a server that never says how long the file is
    When the app downloads the file, and every byte arrives
    Then it is finished
    And the app says that its length was not confirmed

  Scenario: Disk is full
    When a write fails because the disk is full
    Then the download pauses with `disk full`, and the data so far is kept
