@extraction
Feature: Automatic unpacking

  Scenario: Single archive
    When `a.zip` is finished
    Then its files are in the chosen folder

  Scenario: Archive in parts
    Given `film.part1.rar` to `film.part3.rar`
    When the last part is finished
    Then the archive is unpacked once

  Scenario: A part is missing
    Given an archive in three parts whose second part failed
    When the first and the third part are finished
    Then nothing is unpacked, and the package names the missing part

  Scenario: Archives are kept
    Given a new installation
    When an archive was unpacked
    Then the archive is kept, unless the user chose to delete it

  Scenario: Damaged archive
    When an archive is damaged
    Then unpacking fails with `damaged`, no half-written files are left, and the archive is kept

  Scenario: 7-Zip is missing
    Given a device without 7-Zip
    When a RAR archive is finished
    Then the package says that 7-Zip is needed and how to install it
