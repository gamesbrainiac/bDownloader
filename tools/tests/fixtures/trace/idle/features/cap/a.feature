@cap
Feature: A

  Scenario: Runs
    Given x

  @skip
  Scenario: Skipped tag
    Given x

  @slow @wip
  Scenario: Unfinished tag
    Given x

  @skip
  Rule: Later

    Scenario: In a skipped rule
      Given x
