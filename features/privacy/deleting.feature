@privacy
Feature: Deleting all app data

  Scenario: Delete everything
    Given app data and downloaded files on disk, one of them inside the data folder
    When the user chooses to delete all app data
    Then only the downloaded file is left in the data folder, and all downloaded files are kept

  Scenario: Unfinished downloads
    Given an unfinished download next to a file of the user
    When the user chooses to delete all app data
    Then its `.part` file is removed, and the file of the user is kept

  Scenario: Plugins are deleted too
    Given an installed plugin
    When the user chooses to delete all app data
    Then its file and the list of plugins are removed

  Scenario: Download folder behind a link
    Given a download folder that is a link to a folder inside the data folder
    When the user chooses to delete all app data
    Then the downloaded files in it are kept

  Scenario: Link that leads out of the data folder
    Given a link in the data folder to a folder with files of the user
    When the user chooses to delete all app data
    Then the link is removed, and the files that it leads to are kept

  Scenario: Download folder that cannot be found
    Given the download folder `/media/disk/films` on a disk that is not connected
    And an unfinished download in the user's `Downloads` folder
    When the user chooses to delete all app data
    Then nothing is deleted
    And the message names the folder `/media/disk/films`

  Scenario: Wrong data folder
    Given an app whose data folder is set to the user's home folder
    When the user chooses to delete all app data
    Then nothing is deleted, and the user is told so

  Scenario: Credentials in the system's store
    Given an account whose password is in the system's store
    When the user chooses to delete all app data
    Then the password is deleted from the system's store

  Scenario: System's store refuses
    Given an account whose password the system's store does not delete
    When the user chooses to delete all app data
    Then the user is told that the password is still there, and the other app data is kept

  Scenario: Killed while deleting
    Given an app that was killed while it deleted all app data
    When the app starts again
    Then the rest is removed, and downloaded files are kept
