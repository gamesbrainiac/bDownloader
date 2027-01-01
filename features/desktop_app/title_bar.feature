@desktop-app
Feature: Title bar

  Scenario: Desktop that draws no title bar
    Given a Wayland desktop that leaves the title bar to the app
    When the window opens
    Then it has a bar with its title and buttons to minimise, maximise and close, and dragging the bar moves the window

  Scenario: Desktop that draws a title bar
    Given a desktop that draws title bars itself
    When the window opens
    Then it has only the desktop's bar
