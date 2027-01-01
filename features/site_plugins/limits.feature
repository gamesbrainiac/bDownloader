@site-plugins
Feature: Limited plugins
  A plugin gets nothing by itself. It asks, and the app decides.

  Scenario: Request to an undeclared host
    Given a plugin that declares `fakehost.test`
    When it asks the app for a page of `tracker.test`
    Then the request is refused, and the link fails with `plugin error`

  Scenario: Credentials stay with their host
    Given a final download link on another host, `cdn.test`
    When the download starts
    Then the plugin's own host got the password
    And `cdn.test` got the request for the file, without the password and without a cookie

  Scenario: Redirect to another host
    Given a page on a declared host that redirects to an undeclared host
    When the plugin's request follows it
    Then the declared host got the password and the cookie
    And the undeclared host got neither the password nor the cookie

  Scenario: Endless plugin
    When a plugin asks for a 51st request for one link
    Then it is stopped, and other downloads go on

  Scenario: Plugin that never answers
    Given a plugin that runs in an endless loop
    When the app works on its link, on a link of another plugin and on a running download
    Then the app waits 5 seconds for its answer
    And its link fails with `plugin error`, and links of other plugins go on

  Scenario: Plugin crashes
    When a plugin crashes while it reads a page
    Then its link fails with `plugin error`, and the app and running downloads go on
