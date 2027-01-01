@queue
Feature: Order

  Scenario: Higher priority first
    Given a waiting download with high priority at the end of the list
    When the running download finishes
    Then the one with high priority starts next

  Scenario: User moves an item
    When the user moves a waiting download to the top
    Then it starts next among those with the same priority

  Scenario: Force start
    Given a full queue
    When the user forces a download to start
    Then it starts at once, in addition to the limit
