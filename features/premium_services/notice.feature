@premium-services
Feature: Agreement to share links
  The app says that a service sees the links sent to it, before its account is added.

  Scenario: Notice before adding
    When the user starts to add a service account
    Then the app names the service and says that it will see links to supported hosts

  Scenario: User does not agree
    When the user cancels at the notice
    Then no account is saved and nothing was sent
