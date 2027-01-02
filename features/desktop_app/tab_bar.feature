@desktop-app
Feature: Tab bar

  Scenario: Import is a tab before the first import
    Given an app in which nothing was ever imported
    When the user opens the downloads
    Then the tab `Import` is in the tab bar

  Scenario: After an import
    Given an app in which something was imported from JDownloader before
    When the user opens the downloads
    Then the tab `Import` is not in the tab bar

  Scenario: Import again
    Given an app in which something was imported from JDownloader before
    When the user presses `Import from JDownloader` in the settings
    Then the window shows the field for the JDownloader folder

  Scenario: Light colours
    Given a window with dark colours
    When the user picks `Light` in the settings, under Colours
    Then the window has light colours
