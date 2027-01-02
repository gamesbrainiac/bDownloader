@desktop-app
Feature: Menu of a row

  Scenario: Open the menu with the mouse
    Given the downloads `a.bin`, `b.bin` and `c.bin`, of which `a.bin` is picked
    When the user clicks the row of `b.bin` with the right mouse button
    Then only the row of `b.bin` is picked
    And a menu is open that has `Pause`, `Move to bottom` and `Remove`

  Scenario: Open the menu with the keyboard
    Given the downloads `a.bin`, `b.bin` and `c.bin`, of which `a.bin` is picked
    When the user presses Shift+F10
    Then a menu is open that has `Pause`, `Move to bottom` and `Remove`
    And the keyboard focus is on the button `Pause` of the menu

  Scenario: Move a download to the end
    Given the list shows `a.bin`, `b.bin` and `c.bin`, in this order
    And the menu is open, after a right click on `a.bin`
    When the user chooses `Move to bottom` in the menu
    Then the list has `b.bin`, `c.bin` and `a.bin`, in this order

  Scenario: Close the menu
    Given the list shows `a.bin`, `b.bin` and `c.bin`, in this order
    And the menu is open, after a right click on `a.bin`
    When the user presses Escape
    Then the menu is closed, and the keyboard focus is on the download list
