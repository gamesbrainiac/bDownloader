@extraction
Feature: Unpacked files keep the mark of the internet
  Where the system marks files as from the internet, unpacked files get the mark of their archive.

  Scenario: Files of a marked archive
    When an archive from the internet is unpacked
    Then each of its files got the archive's mark before it came into the user's folder
