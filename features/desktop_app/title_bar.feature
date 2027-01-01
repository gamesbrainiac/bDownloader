@desktop-app
Feature: Title bar

  Scenario: Desktop that draws no title bar
    Given a Wayland desktop that leaves the title bar to the app
    When the window opens
    Then it has a bar with its title and buttons to minimise, maximise and close
    And dragging the bar moves the window

  Scenario: Desktop that draws a title bar
    Given a Wayland desktop that does not leave the title bar to the app
    When the window opens
    Then the window draws no title bar of its own
