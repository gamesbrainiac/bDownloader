@watch-folder
Feature: Job files are not trusted
  A job file cannot make the app contact the user's own network, and the app never reads as a job what it
  downloaded itself.

  Scenario: Job with a local address
    Given automatic start is on
    When a job with `autoStart=TRUE` has a link to a private address
    Then nothing is sent to that address, and the link waits and says why

  Scenario: User starts a local link by hand
    Given a link to a private address from a job
    When the user starts it in the link grabber
    Then the app downloads it

  Scenario: Watch folder in the download folder
    When the user sets a watch folder inside the download folder
    Then it is refused with the reason

  Scenario: Watch folder that is the download folder by another name
    Given a watch folder that is a symbolic link to the download folder
    When a job file appears there
    Then it is not read, and the user is told why

  Scenario: Downloaded job file
    Given a package that downloads into the watch folder
    When the app downloads a file named `x.crawljob`
    Then the file is saved in the watch folder, and the link grabber stays empty

  Scenario: User pastes a local link that waits
    Given a link to a private address from a job
    When the user pastes the link `http://192.168.1.1/file.bin`
    Then it is checked and counts as the user's own
