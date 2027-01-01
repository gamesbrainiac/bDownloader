@saved-state
Feature: Damaged state

  Scenario: Damaged file
    Given a state file that is cut off
    When the app starts
    Then it uses the previous copy and tells the user

  Scenario: Both copies damaged
    Given a state file and a previous copy that are both damaged
    When the app starts
    Then it starts with an empty list, keeps the damaged files and says where they are

  Scenario: State from a newer version
    Given state written by a newer version of the app
    When the app starts
    Then it refuses to change it and says which version is needed
