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

  Scenario: Damaged settings
    Given settings with a proxy, and both copies of them are damaged
    When the app starts
    Then the user is told that a proxy may be lost, and that nothing is sent until they start

  Scenario: One setting that cannot be read
    Given settings with a proxy and a number of retries that is not a number
    When the app starts
    Then the proxy is kept, and the retries have their first value
    And the user is told that the retries could not be read

  Scenario: State from a newer version
    Given state written by a newer version of the app
    When the app starts
    Then it refuses to change it and says which version is needed
