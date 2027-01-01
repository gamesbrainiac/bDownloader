@plugin-sdk
Feature: Writing a plugin

  Scenario: Test with written answers
    Given a plugin test with written answers of a site
    When the plugin asks for a page that has no written answer
    Then the test fails and shows the request that the plugin made

  Scenario: Name is taken
    Given a folder `videos` with a file in it
    When an author runs `bdownloader plugin new videos`
    Then the command fails, and the folder is unchanged

  Scenario: Checking a plugin file
    Given a plugin file that declares `videos.test`
    When an author runs `bdownloader plugin check` with it
    Then the command shows its name, version, SDK version and hosts, and exits with 0

  Scenario: Checking a file that would be refused
    Given a plugin file that declares `*`
    When an author runs `bdownloader plugin check` with it
    Then the command gives the same reason as the app, and exits with 1
