@installed-plugins
Feature: Adding a plugin
  A plugin from a file is used only after the user has agreed.

  Scenario: Plugin from a file
    Given a plugin file for `videos.test`
    When the user chooses the file
    Then its name, version, author and the host `videos.test` are shown
    And a link of `videos.test` is still a direct link

  Scenario: User agrees
    Given a plugin file for `videos.test` whose details are shown
    When the user agrees
    Then the plugin handles links of `videos.test`, also after a restart

  Scenario: User declines
    Given a plugin file for `videos.test` whose details are shown
    When the user declines
    Then nothing of the plugin is saved

  Scenario: File is not a plugin
    When the user chooses a file that is damaged or is not a plugin
    Then it is refused with `not a bDownloader plugin`, and nothing is saved

  Scenario: Plugin needs a newer app
    When the user chooses a plugin made with a newer SDK than the app has
    Then it is refused with `needs a newer bDownloader`

  Scenario: Hosts that are too broad
    When the user chooses a plugin that declares `*`, `com` or `192.168.1.1`
    Then it is refused, and the message names that host
