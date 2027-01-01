@desktop-app
Feature: Adding links

  Scenario: Paste in the window
    When the user pastes text with links into the window
    Then the link grabber opens and has them

  Scenario: Add dialog
    When the user adds links with a folder, a package name and a password
    Then the new package has all three
