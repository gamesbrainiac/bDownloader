@desktop-app
Feature: Adding links

  Scenario: Paste in the window
    When the user pastes text with links into the window
    Then the link grabber opens and has them

  Scenario: Add dialog
    When the user adds links with a folder, a package name and a password
    Then the new package has all three

  Scenario: Several links in one field
    Given the dialog for adding links, with an empty field for the links
    When the user pastes three links into the field, each on a line of its own
    Then the dialog says `3 links` under the field

  Scenario: Text that is not a link
    Given the dialog for adding links, with an empty field for the links
    When the user types `https://files.test/a.bin`, and on the next line `files.test/b.bin`
    Then the dialog says that there is 1 link, and that `files.test/b.bin` is not a link
