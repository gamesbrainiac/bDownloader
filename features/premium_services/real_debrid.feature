@premium-services
Feature: Direct links from a service

  Scenario: Link through Real-Debrid
    Given a Real-Debrid account that supports `bighost.test`
    When a link to `bighost.test` is downloaded
    Then Real-Debrid gives the direct link, and the file is downloaded from there
