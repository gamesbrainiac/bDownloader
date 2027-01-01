@desktop-app
Feature: Questions

  Scenario: Captcha question
    When a download needs a captcha
    Then the picture, the host and the number of waiting captchas are shown

  Scenario: Several questions
    Given a captcha and a question for a password
    When the user answers the first
    Then the other is shown

  Scenario: Closing during downloads
    Given running downloads
    When the user closes the window
    Then the app asks first, and says which downloads cannot resume
