@desktop-app
Feature: Privacy view

  Scenario: Activity list
    Given a download from `files.test`
    When the user opens the activity list
    Then it has `files.test` and the link it was for

  Scenario: Long activity list
    Given an app that has made 5003 requests
    When the user opens the activity list
    Then it has the newest 5000, and says that 3 older ones are left out

  Scenario: Consents in one place
    When the user opens the privacy settings
    Then every consent is listed with its text and a switch

  Scenario: Deleting all app data asks first
    When the user presses `Delete all app data`
    Then the app asks whether to delete it, with the focus on `Keep my data`
    And the question names the settings, the download list, the accounts, the plugins and the crash details
    And the question says that unfinished downloads are deleted, and that finished files stay

  Scenario: User keeps the app data
    Given an app with a download, which asks whether to delete all app data
    When the user presses `Keep my data`
    Then the question is gone, and the download is still in the list

  Scenario: User deletes the app data
    Given an app with a download, which asks whether to delete all app data
    When the user presses `Delete the data`
    Then the download list is empty
    And the app says that finished files are still there
