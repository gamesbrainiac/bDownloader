@extraction
Feature: Harmful archives

  Scenario: Path that leaves the folder
    Given an archive with the file `../../evil.sh`
    When it is unpacked
    Then it is refused, and nothing is written outside the folder

  Scenario: Link that leaves the folder
    Given a system file `/etc/passwd`
    And an archive with a link to `/etc` and a file inside that link
    When it is unpacked
    Then it is refused, and nothing is written outside the folder

  Scenario: Archive that grows too much
    Given a 1 MiB archive of a file of 100 GiB
    When it is unpacked
    Then it stops at the limit, and the user can choose to go on
