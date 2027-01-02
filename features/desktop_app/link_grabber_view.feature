@desktop-app
Feature: Link grabber view

  Scenario: Start all links
    Given three links in the link grabber
    When the user starts all links
    Then the link grabber has no links any more
    And it says that 3 links went to the downloads

  Scenario: Go to the started links
    Given three links that went from the link grabber to the downloads, while the link grabber is still open
    When the user presses the button `Go to downloads`
    Then the downloads are shown, with the three links

  Scenario: Remove a link with the keyboard
    Given a picked link in the link grabber
    When the user presses Delete
    Then the link is gone from the link grabber

  Scenario: Narrow window
    Given three links in the link grabber
    When the user makes the window 640 points wide
    Then the file name of each link is inside the window, and wide enough to read
