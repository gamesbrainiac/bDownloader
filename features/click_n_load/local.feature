@click-n-load
Feature: Local only

  Scenario: Request from another device
    When another device connects to port 9666
    Then the connection is refused

  Scenario: Foreign host name
    When a request has the header `Host: evil.test`
    Then it is refused

  Scenario: Automatic start does not apply
    Given automatic start is on
    When a page sends links
    Then they wait in the grabber, and the page's address is shown

  Scenario: Port is taken
    Given JDownloader is running and uses port 9666
    When bDownloader starts
    Then it starts without Click'n'Load and says which port is taken

  Scenario: Turned off
    When the user turns Click'n'Load off
    Then nothing listens on port 9666
