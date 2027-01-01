@premium-services
Feature: Direct links from a service

  Scenario: Link through TorBox
    Given a TorBox account that supports `bighost.test`
    When a link to `bighost.test` is downloaded
    Then TorBox gives the direct link, and the file is downloaded from there

  Scenario: File is not ready yet
    Given a service that first has to fetch the file itself
    When the link is downloaded
    Then the app shows the service's progress and starts when the file is ready
