@privacy
Feature: Every request has a reason

  Scenario: Request for an added link
    Given a link that the user added
    When the app requests it
    Then the request is allowed, and the activity list shows the host and the link it was for

  Scenario: Request without consent
    Given a request that needs a consent that is off
    When the app tries to send it
    Then it is refused before any connection is opened

  Scenario: Reason that does not fit the address
    Given a link that the user added
    When the app gives it as the reason for a request to another host
    Then it is refused before any connection is opened

  Scenario: No identifying headers
    When the app requests the link `https://files.test/a.zip`
    Then the request goes to `https://files.test/a.zip`
    And it has the headers `User-Agent: bDownloader`, `Accept: */*` and `Accept-Encoding: identity`, and no others
