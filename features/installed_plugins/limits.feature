@installed-plugins
Feature: Same limits as built-in plugins

  Scenario: Plugin that asks the system for files
    When the user chooses a plugin file that imports a function to open files
    Then it is refused with `asks for access that plugins do not get`

  Scenario: Installed plugin and an undeclared host
    Given an installed plugin that declares `videos.test`
    When it asks the app for a page of `tracker.test`
    Then no request is sent, and the link fails with `plugin error`

  Scenario: Installed plugin and a password
    Given an installed plugin with an account
    When it signs in
    Then `videos.test` gets the password, and the plugin gets `(secret)` in its place

  Scenario: Installed plugin in an endless loop
    Given an installed plugin that never answers
    When the app works on its link and on another download
    Then its link fails with `plugin error` after 5 seconds, and the other download goes on

  Scenario: Installed plugin that fills the memory
    Given an installed plugin that asks for more and more memory
    When the app works on its link and on another download
    Then its link fails with `plugin error`, and the other download goes on

  Scenario: Plugin file was changed
    Given an installed plugin
    When its saved file is changed and the app starts
    Then the plugin is not run, and the user is told that its file has changed
