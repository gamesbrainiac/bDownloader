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
    When its time runs out, and the app runs on for 10 hours without the user
    Then its host was asked for 1 picture in all
    And the window says `The picture has run out.`
    And the window has the button `New picture`

  Scenario: New picture
    Given a captcha whose time ran out after two wrong answers
    When the user presses `New picture`
    Then its host is asked once for a new captcha, and the app shows it
    And a third wrong answer still brings another captcha
