@queue
Feature: Control

  Scenario: Pause everything
    Given 3 running downloads
    When the user pauses the queue
    Then all 3 downloads are paused, and the waiting downloads still wait

  Scenario: Disabled download
    When the user disables a waiting download
    Then the queue passes over it until it is enabled again

  Scenario: Reset
    Given a half-finished download
    When the user resets it
    Then its `.part` file is deleted and it waits from the start

  Scenario: Stop after the current ones
    When the user chooses to stop after the running downloads
    Then they finish and no others start
