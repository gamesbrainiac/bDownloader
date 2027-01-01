@accounts
Feature: Using accounts
  Downloads use a working account for their host if there is one.

  Scenario: Premium account is used
    Given a premium account for `fakehost.test`
    When a file from it is downloaded
    Then there is no wait and no captcha

  Scenario: Two accounts
    Given two accounts for one host, the first of which has no traffic left
    When a file is downloaded
    Then the second account is used

  Scenario: Account expired
    Given an expired account
    When a file is downloaded
    Then the user is told once, and the download goes on as a free one if the host allows that

  Scenario: Session ended
    Given an account whose session has ended
    When a file is downloaded
    Then the app signs in again once and goes on

  Scenario: Repeated sign-in failure
    When signing in fails twice in a row
    Then the account is paused, so that the service does not lock it
