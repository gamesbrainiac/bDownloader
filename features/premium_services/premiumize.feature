@premium-services
Feature: Downloading through Premiumize

  Scenario: Link through Premiumize
    Given a Premiumize account that supports `bighost.test`
    When a link to `bighost.test` is downloaded
    Then Premiumize gives the direct link, and the file is downloaded from there
