@captchas
Feature: Asking the user

  Scenario: Text captcha
    Given a download that needs a text captcha
    When the user types the right answer
    Then the download starts

  Scenario: Captcha where the user clicks
    Given a captcha that asks for a point in a picture
    When the picture is shown at twice its size, and the user clicks at 300, 80
    Then the plugin gets the picture's own pixel 150, 40

  Scenario: Wrong answer
    When the answer is wrong
    Then a new captcha is shown, up to 3 times

  Scenario: Unsupported captcha
    Given a host that uses a captcha we cannot show
    When a download needs it
    Then the link fails with `captcha not supported`, and the user can open the page in a browser
