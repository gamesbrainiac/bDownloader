@premium-services
Feature: Direct links from a service
  With a working account of a service, links to hosts that it supports are downloaded through it.

  Scenario: Unsupported host
    Given a service that does not support `small.test`
    When a link to `small.test` is downloaded
    Then the link is not sent to the service
