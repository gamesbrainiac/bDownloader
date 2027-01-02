@desktop-app
Feature: Picking several rows

  Scenario: Pick a second row
    Given the downloads `a.bin`, `b.bin` and `c.bin`, of which `a.bin` is picked
    When the user holds Ctrl and clicks the row of `c.bin`
    Then the rows of `a.bin` and `c.bin` are picked, and that of `b.bin` is not

  Scenario: Pick a range
    Given the downloads `a.bin`, `b.bin` and `c.bin`, of which `a.bin` is picked
    When the user holds Shift and clicks the row of `c.bin`
    Then the rows of `a.bin`, `b.bin` and `c.bin` are picked

  Scenario: Pick everything
    Given the downloads `a.bin`, `b.bin` and `c.bin`, of which `a.bin` is picked
    When the user presses Ctrl+A
    Then every row of the list is picked

  Scenario: Pause several downloads
    Given the running downloads `a.bin`, `b.bin` and `c.bin`, of which `a.bin` and `c.bin` are picked
    When the user presses the button `Pause 2`
    Then `a.bin` and `c.bin` are paused, and `b.bin` is still running

  Scenario: Remove several downloads
    Given the running downloads `a.bin`, `b.bin` and `c.bin`, of which `a.bin` and `c.bin` are picked
    When the user presses Delete
    Then one question asks whether to remove 2 downloads
    And `a.bin`, `b.bin` and `c.bin` are still in the list

  Scenario: Remove several links
    Given a question whether to remove the links `a.bin` and `c.bin` from a link grabber that also has `b.bin`
    When the user presses the button `Remove`
    Then the link grabber shows the file `b.bin` and no other
