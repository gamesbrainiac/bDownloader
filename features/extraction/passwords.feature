@extraction
Feature: Passwords

  Scenario: Password from the list
    Given a password list that has the right one
    When a protected archive is finished
    Then it is unpacked without a question

  Scenario: No password fits
    When no known password fits
    Then the user is asked, and other packages go on

  Scenario: Password is not visible to others
    When 7-Zip runs with a password
    Then 7-Zip gets the password on its standard input, and not in its command line
