@premium-services
Feature: The user's order
  If several services or accounts can handle a link, the app uses them in the order that the user set.

  Scenario: First choice works
    Given the order TorBox, then Real-Debrid
    When both support a link
    Then only TorBox gets the link

  Scenario: First choice fails
    Given the order TorBox, then Real-Debrid
    When TorBox reports that the host is down
    Then Real-Debrid is tried

  Scenario: Account for the host itself
    Given a premium account for the host and one for a service
    When a link to that host is downloaded
    Then the host's own account is used, unless the user set another order
