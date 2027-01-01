@desktop-app
Feature: Questions before something is lost or saved elsewhere

  Scenario: Folder outside the download folder
    Given a package from a job file that asks for the folder `/archive/films`, while the download folder is `/downloads`
    When the user starts the package
    Then the window shows `/archive/films` and asks whether to allow it
    And the package is still in the link grabber, and not in the download list

  Scenario: Allowing the folder
    Given the question whether a package may go to `/archive/films`
    When the user allows the folder
    Then the package starts, with `/archive/films` as its folder

  Scenario: Using the own download folder
    Given the question whether a package may go to `/archive/films`
    When the user chooses their download folder
    Then the package starts, with the download folder as its folder

  Scenario: Limit reached
    When an archive stops at the unpacking limit of 50 GiB
    Then the question names the limit and how much was unpacked
    And nobody has asked to unpack the archive anyway

  Scenario: Going on after the limit
    Given the question about an archive that stopped at a limit
    When the user chooses to unpack the archive anyway
    Then the app is asked to unpack that archive anyway

  Scenario: Pause that loses data
    Given a running download at 50 of 100 MiB, whose server cannot resume
    When the user pauses it
    Then it says that 50 MiB would be thrown away
    And the download still runs

  Scenario: Confirming the pause
    Given the question before a pause that loses data
    When the user presses `Pause and throw away`
    Then the download is paused

  Scenario: File that changed on the server
    Given a running download at 50 of 100 MiB
    When the app finds that the file on the server has changed
    Then the window asks whether to start over, and says that 50 MiB would be thrown away
    And the download is paused, and keeps its 50 MiB

  Scenario: Starting over with the changed file
    Given the question about a file that changed on the server
    When the user presses `Start over`
    Then the download runs again, from the beginning
