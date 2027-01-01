@click-n-load
Feature: Refused input

  Scenario: Key function with logic
    When a page posts a key function that does more than return one string
    Then it is not run, and the user sees that the page is not supported

  Scenario: Request that is too large
    When a page posts more than 10 MiB
    Then the request is refused, and the app keeps running

  Scenario: Wrong key
    When encrypted links do not decrypt to text
    Then nothing is added, and the user sees the reason
