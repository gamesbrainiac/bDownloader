@plugin-sdk
Feature: Writing a plugin

  Scenario: Test with written answers
    Given a plugin test with written answers of a site
    When the plugin asks for a page that has no written answer
    Then the test fails and shows the request that the plugin made
