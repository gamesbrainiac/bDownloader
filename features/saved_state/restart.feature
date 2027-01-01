@saved-state
Feature: State survives a restart

  Scenario: Normal restart
    Given a list with finished, paused and waiting downloads
    When the app restarts
    Then each has the same place, state and progress

  Scenario: App is killed
    Given a running download
    When the app is killed and starts again
    Then the download continues, and the finished file is identical to the server's

  Scenario: Progress is never ahead of the data
    When the app is killed at any moment
    Then the saved progress covers only data that is on the disk

  Scenario: Settings after a restart
    Given a user who changed the number of downloads at once
    When the app restarts
    Then the number of downloads at once is the user's, and every other setting has its first value
