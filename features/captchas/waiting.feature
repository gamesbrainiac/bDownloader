@captchas
Feature: Not in the way

  Scenario: Others go on
    Given a download that waits for a captcha
    When others are ready
    Then they start

  Scenario: Several captchas
    Given three downloads that need captchas
    When the user answers one
    Then the captcha of the second download is shown, with 2 captchas left

  Scenario: Skipped captcha
    When the user skips a captcha
    Then that download is passed over until the user starts it again

  Scenario: Captcha runs out
    Given a captcha that is shown after two wrong answers
    When the time in which it is valid runs out
    Then it is replaced by a new one, without counting as a wrong answer
