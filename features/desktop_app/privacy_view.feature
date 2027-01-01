@desktop-app
Feature: Privacy view

  Scenario: Activity list
    Given a download from `files.test`
    When the user opens the activity list
    Then it has `files.test` and the link it was for

  Scenario: Consents in one place
    When the user opens the privacy settings
    Then every consent is listed with its text and a switch
