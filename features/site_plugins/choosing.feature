@site-plugins
Feature: Choosing a plugin

  Scenario: Known host
    Given a plugin for `fakehost.test`
    When `https://fakehost.test/f/123` is added
    Then that plugin handles it

  Scenario: Subdomain
    Given a plugin for `fakehost.test`
    When `https://www.fakehost.test/f/123` is added
    Then that plugin handles it

  Scenario: Similar host name
    Given a plugin for `fakehost.test`
    When `https://notfakehost.test/f/123` is added
    Then it is treated as a direct link
