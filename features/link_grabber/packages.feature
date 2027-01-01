@link-grabber
Feature: Packages
  The grabber puts related files into one package, and the user can change that.

  Scenario: Archive parts
    When `film.part1.rar`, `film.part2.rar` and `film.part3.rar` are added
    Then they are in one package called `film`

  Scenario: Unrelated files
    When `song.mp3` and `manual.pdf` are added in separate steps
    Then they are in separate packages

  Scenario: Name from the source
    When links arrive with the package name `Holiday`
    Then they are in one package called `Holiday`

  Scenario: Missing part
    When parts 1 and 3 of an archive are added, but not part 2
    Then the package is marked as incomplete

  Scenario: User moves a file
    When the user moves a file to another package
    Then it stays there after later checks
