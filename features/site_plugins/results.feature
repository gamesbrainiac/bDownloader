@site-plugins
Feature: Clear results
  A plugin ends in a download or in a reason that the user can act on.

  Scenario: Free download with a wait
    Given a host that makes free users wait 30 seconds
    When a download starts
    Then the remaining wait is shown, and the download starts after it

  Scenario: Daily limit reached
    When a host says that the limit is reached for 2 hours
    Then downloads from it wait for 2 hours
    And a download from another host goes on

  Scenario: Site has changed
    When a page does not have what the plugin expects
    Then the link fails with `plugin out of date`
    And the message names the plugin `Fake host`

  Scenario: Link expires during a pause
    Given a paused download whose direct link is no longer valid
    When it continues
    Then the plugin gets a new link, and the download resumes from its progress
