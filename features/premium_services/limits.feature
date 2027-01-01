@premium-services
Feature: Service limits
  The app keeps to a service's limits and shows them to the user.

  Scenario: Too many requests
    Given an account of one service
    When the service answers that there were too many requests and names a wait of 30 seconds
    Then the app sends it nothing for 30 seconds, and the download shows why it waits

  Scenario: Too many requests without a wait time
    Given an account of one service
    When the service answers that there were too many requests and names no wait
    Then the app sends it nothing for 60 seconds, and for twice as long after each repeat, up to 15 minutes

  Scenario: Traffic used up
    When a service reports that the account's traffic is used up
    Then the next service in the order is used, or the download waits with that reason
