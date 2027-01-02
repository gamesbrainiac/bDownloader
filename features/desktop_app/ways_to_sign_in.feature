@desktop-app
Feature: Ways to sign in
  The window offers every way to sign in that a service's plugin names, in the plugin's order.

  Scenario: Service with two ways to sign in
    When the user starts to add an account of `Example Box`
    Then the window shows the code, and offers the API key as the other way

  Scenario: Taking the other way
    Given the window shows a code, and offers the API key as the other way
    When the user takes the API key instead
    Then the window asks for the API key and offers the code, and the app no longer waits for that code
