@settings
Feature: Private defaults

  Scenario: First settings
    Given a new installation
    When the settings are shown
    Then clipboard watching, the watch folder and every consent are off
