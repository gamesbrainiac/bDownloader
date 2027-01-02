@desktop-app
Feature: Downloads view

  Scenario: Close a package with its arrow
    Given a package `Films` with the file `film.mkv`
    When the user clicks the arrow in the row of `Films`
    Then the row of `film.mkv` is hidden
    And the row of `Films` is still shown

  Scenario: Nothing is picked
    Given a list in which no row is picked
    When the user opens the downloads
    Then there is no button to pause or to remove a row

  Scenario: A row is picked
    Given a list in which no row is picked
    When the user clicks the row of `film.mkv`
    Then there are buttons to pause and to remove it
