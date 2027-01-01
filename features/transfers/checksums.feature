@transfers
Feature: Checksums
  If a checksum is known, the finished file is checked against it.

  Scenario: Checksum fits
    Given a link with the right SHA-256
    When the download finishes
    Then it is marked as checked

  Scenario: Checksum does not fit
    Given a link with another SHA-256
    When the download finishes
    Then it is marked `checksum failed`, and is not unpacked
