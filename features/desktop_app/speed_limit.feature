@desktop-app
Feature: Speed limit at hand

  Scenario: Open the limit from the status line
    Given the tab `Downloads` is open
    And the speed limit is set to 0, which means no limit
    When the user clicks the speed at the bottom of the window
    Then a dialog asks for the speed limit, with the keyboard focus in its field

  Scenario: Set a limit
    Given the dialog that asks for the speed limit, in an app without one
    When the user enters `2048` as the limit in KiB/s
    Then the speed limit is 2048 KiB/s
    And the lowest 30 points of the window show `0 bytes/s, limit 2 MiB/s`

  Scenario: Remove the limit
    Given the dialog that asks for the speed limit, in an app with a limit of 2048 KiB/s
    When the user presses the button `No limit`
    Then the app has no speed limit
