@installed-plugins
Feature: Managing plugins

  Scenario: Update with another host
    Given an installed plugin for `videos.test`
    When the user chooses a newer version that also declares `cdn-videos.test`
    Then `cdn-videos.test` is shown as new, and the old version is used until the user agrees

  Scenario: File with another author
    Given an installed plugin for `videos.test` by `Ann`
    When the user chooses a newer version by `Mallory`
    Then the app says that it replaces the plugin by `Ann` with a file by `Mallory`, and shows all its hosts again

  Scenario: Agreeing to a file with another author
    Given an installed plugin with an account
    When the user agrees to a newer version by `Mallory`
    Then the file by `Mallory` is used, and the account and its credentials are deleted

  Scenario: Same host as a built-in plugin
    Given a built-in plugin for `fakehost.test`
    When the user adds a plugin that also declares `fakehost.test`
    Then the user is asked which of the two to use, and only that one handles its links

  Scenario: Turning a plugin off
    Given an installed plugin for `videos.test`
    When the user turns it off
    Then links of `videos.test` are treated as direct links

  Scenario: Removing a plugin
    Given an installed plugin with an account
    When the user removes the plugin
    Then its file and the credentials of its account are deleted

  Scenario: No plugin is fetched
    Given an installed plugin
    When the app starts and stays idle
    Then no request is made
