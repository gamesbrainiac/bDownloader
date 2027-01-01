@link-grabber
Feature: Finding links
  The grabber finds every HTTP and HTTPS link in text, whatever surrounds it.

  Scenario: Links in prose
    When the user pastes `Get https://files.test/a.zip, then (https://files.test/b.zip).`
    Then the grabber has `https://files.test/a.zip` and `https://files.test/b.zip`

  Scenario: Links in HTML
    When the user pastes `<a href="https://files.test/a.zip?x=1&amp;y=2">`
    Then the grabber has `https://files.test/a.zip?x=1&y=2`

  Scenario: Text without links
    When the user pastes `See you on Friday. Bring the files (and the cake) - http is not enough.`
    Then the grabber stays as it was and says that it found none

  Scenario: Same link twice
    Given the user has pasted `https://files.test/a.zip`
    When the user pastes `https://files.test/a.zip`
    Then the grabber has `https://files.test/a.zip`

  Scenario: Link that is already downloaded
    Given a finished download of `https://files.test/a.zip`
    When the user pastes `https://files.test/a.zip`
    Then the grabber marks it as already downloaded
    And it stays in the grabber, and no download is added

  Scenario: Very large paste
    When the user pastes 5 MiB of text with 10,000 links
    Then all 10,000 are found within 2 seconds
