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

  Scenario: Page that redirects to http
    Given a page at `https://fakehost.test/f/1` that redirects to `http://fakehost.test/f/1`
    When the plugin asks for the page
    Then no server gets a request over `http`
    And the link fails with `connection is not secure enough`

  Scenario: File that redirects to http
    Given a plugin's file at an `https` address that redirects to the same address over `http`
    When the app downloads the file
    Then no server gets a request over `http`
    And the link fails with `connection is not secure enough`

  Scenario: Page that shows the password
    Given an account with the password `one&two "3"`
    And a page that shows it as HTML, in two addresses, in a script and as base64
    When the plugin gets the page
    Then each of the 5 places has `(secret)` instead

  Scenario: One secret inside another
    Given an account with the password `blue`
    And the account also has the token `sky-blue-77`
    And a page with the text `Token: sky-blue-77.`
    When the plugin gets the page
    Then the page's text is `Token: (secret).`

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
