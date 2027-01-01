@privacy
Feature: Explicit consent

  Scenario: Consent is off by default
    When a new consent is added to the app
    Then it is off until the user turns it on

  Scenario: Dismissed question
    Given a consent question on screen
    When the user closes it without choosing
    Then it counts as no

  Scenario: Consent taken back
    Given a consent that is on
    When the user turns it off
    Then the next request that needs it is refused

  Scenario: Changed purpose
    Given a user who agreed to an earlier text
    When a new version changes what is sent
    Then the consent is off again until the user agrees to the new text
