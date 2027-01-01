@accounts
Feature: Managing accounts
  The user can add, check, disable and remove accounts for each service.

  Scenario: Valid account
    When the user adds a valid account
    Then it is listed with its type and expiry date

  Scenario: Wrong password
    When the user adds an account with a wrong password
    Then it is not saved, and the service's reason is shown

  Scenario: Service not reachable
    When the user adds an account, and the service does not answer
    Then it is not called invalid, and the user can try again

  Scenario: Removed account
    Given an account whose credentials are on the device
    When the user removes it
    Then its credentials are deleted from the device
