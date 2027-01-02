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
    Given a captcha that is shown
    When its time runs out, and nobody does anything for 10 hours
    Then the app says that the picture has run out, and has asked its host for nothing

  Scenario: New picture
    Given a captcha whose time ran out after two wrong answers
    When the user presses `New picture`
    Then its host is asked once for a new captcha, and the app shows it
    And the one that ran out does not count as a wrong answer
