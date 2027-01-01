@slow @cap
Feature: A
  Scenario: Known
    Given a doc string
      """
      Scenario: Inside a doc string
      """
  Scenario Outline: Outlined
    Given <x>
    Examples:
      | x |
      | 1 |
  Scenario: Unknown
    Given x
